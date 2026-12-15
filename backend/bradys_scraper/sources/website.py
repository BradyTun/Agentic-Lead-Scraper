import hashlib
import http.client
import ipaddress
import json
import re
import socket
import ssl
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from html.parser import HTMLParser
from time import monotonic
from urllib.parse import quote, urljoin, urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser

from bradys_scraper.sources.live_directories import website_domain
from bradys_scraper.sources.contracts import Capability, Fact, Record, SearchPage
from bradys_scraper.integrations.http import ToolError


USER_AGENT = "BradysScraper"
HTTP_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="public-website")
MAX_BYTES = 1_000_000
BLOCKED_HOSTS = {"linkedin.com", "lnkd.in", "google.com", "goo.gl", "maps.app.goo.gl"}
NAT64_NETWORKS = tuple(map(ipaddress.ip_network, ("64:ff9b::/96", "64:ff9b:1::/48")))
ORGANIZATION_TYPES = {
    "organization", "corporation", "ngo", "localbusiness", "restaurant", "cafeorcoffeeshop",
    "foodestablishment", "store", "hotel", "lodgingbusiness", "medicalbusiness", "dentist",
    "professionalservice", "autodealer", "healthandbeautybusiness", "realestateagent",
    "financialservice", "legalservice", "bakery", "pharmacy", "hospital", "educationalorganization",
}
PHYSICAL_TYPES = ORGANIZATION_TYPES - {"organization", "corporation", "ngo", "educationalorganization"}


def public_url(value):
    try:
        url = urlsplit(value)
        host = (url.hostname or "").encode("idna").decode().rstrip(".").lower()
        default_port = {"http": 80, "https": 443}.get(url.scheme)
        valid = default_port and url.port in (None, default_port) and not url.username and not url.password
    except (ValueError, UnicodeError):
        valid = False
    if (not valid or len(value) > 2000 or "." not in host
            or not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", host)
            or any(host == blocked or host.endswith("." + blocked) for blocked in BLOCKED_HOSTS)
            or any(part in {"google", "linkedin"} for part in host.split(".")[:-1])):
        raise ToolError("invalid_url", "Use a public HTTP or HTTPS business directory URL.")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return urlunsplit((url.scheme, host, quote(url.path or "/", safe="/%:@!$&'()*+,;=-._~"),
                           quote(url.query, safe="/?%:@!$&'()*+,;=-._~"), ""))
    raise ToolError("invalid_url", "Use a public website hostname.")


def addresses(host, port):
    candidates = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    for candidate in candidates:
        address = ipaddress.ip_address(candidate[4][0])
        if (not address.is_global or address.is_multicast or address.is_reserved
                or getattr(address, "is_site_local", False) or getattr(address, "ipv4_mapped", None)
                or getattr(address, "sixtofour", None) or getattr(address, "teredo", None)
                or any(address in network for network in NAT64_NETWORKS)):
            raise ToolError("invalid_url", "The website resolves to an address the app cannot access.")
    return candidates


def remaining(deadline):
    seconds = deadline - monotonic()
    if seconds <= 0:
        raise ToolError("timeout", "The public website request timed out.")
    return seconds


def pinned_socket(host, port, deadline):
    for family, kind, proto, _, address in addresses(host, port):
        connection = socket.socket(family, kind, proto)
        try:
            connection.settimeout(min(remaining(deadline), 3))
            connection.connect(address)
            return connection
        except (OSError, ToolError):
            connection.close()
    raise ToolError("network", "The public website could not be reached.")


def fetch(url, deadline):
    target = urlsplit(url)
    port = 443 if target.scheme == "https" else 80
    connection_type = http.client.HTTPSConnection if port == 443 else http.client.HTTPConnection
    connection = connection_type(target.hostname, timeout=remaining(deadline))
    # Pin the validated DNS address while preserving the actual hostname for Host and TLS SNI.
    connection._create_connection = lambda *_args, **_kwargs: pinned_socket(target.hostname, port, deadline)
    try:
        connection.request("GET", urlunsplit(("", "", target.path, target.query, "")),
                           headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity", "Connection": "close"})
        with connection.getresponse() as response:
            content = bytearray()
            if response.status == 200:
                while chunk := response.read1(32_768):
                    remaining(deadline)
                    content.extend(chunk)
                    if len(content) > MAX_BYTES:
                        raise ToolError("response_limit", "The public website response exceeded 1 MB.")
            return response.status, response.headers, bytes(content)
    except (OSError, ssl.SSLError, http.client.HTTPException) as exc:
        raise ToolError("network", "The public website could not be reached.") from exc
    finally:
        connection.close()


def fetch_directory(url, deadline):
    origin = urlsplit(url)[:2]
    robots_url = urlunsplit((*origin, "/robots.txt", "", ""))
    status, _, content = fetch(robots_url, deadline)
    robots = RobotFileParser(robots_url)
    if status == 200:
        robots.parse(content.decode("utf-8", "replace").splitlines())
    elif status not in {404, 410}:
        raise ToolError("robots", "The site's crawler rules could not be verified.")
    for _ in range(4):
        if status == 200 and not robots.can_fetch(USER_AGENT, url):
            raise ToolError("robots", "The site's crawler rules disallow this page.")
        code, headers, content = fetch(url, deadline)
        if code in {301, 302, 303, 307, 308} and headers.get("Location"):
            url = public_url(urljoin(url, headers["Location"]))
            if urlsplit(url)[:2] != origin:
                raise ToolError("redirect", "Use the directory's final URL when adding the source.")
        elif code == 200 and headers.get_content_type() in {"text/html", "application/xhtml+xml"}:
            return url, content.decode(headers.get_content_charset() or "utf-8", errors="replace")
        else:
            raise ToolError("rejected", "The site did not serve a public HTML page.")
    raise ToolError("redirect", "The site redirected too many times.")


class DirectoryPage(HTMLParser):
    def __init__(self, listing_class):
        super().__init__()
        self.scripts = []
        self.current = None
        self.listing_class = listing_class
        self.anchor = None
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("type") == "application/ld+json":
            self.current = []
        if tag == "a" and self.listing_class in (attrs.get("class") or "").split() and attrs.get("href"):
            self.anchor = (attrs["href"], [])

    def handle_data(self, data):
        if self.current is not None:
            self.current.append(data)
        elif self.anchor is not None:
            self.anchor[1].append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self.current is not None:
            self.scripts.append("".join(self.current))
            self.current = None
        if tag == "a" and self.anchor is not None:
            self.links.append(self.anchor)
            self.anchor = None


def entries(document):
    pending = [document]
    while pending:
        item = pending.pop()
        if isinstance(item, list):
            pending.extend(reversed(item))
        elif isinstance(item, dict):
            yield item
            pending.extend(item.get(key) for key in reversed(("@graph", "itemListElement", "item", "mainEntity",
                                                              "department", "subOrganization", "location")) if key in item)


def type_names(value):
    values = value if isinstance(value, list) else [value]
    return [item.rsplit("/", 1)[-1] for item in values if isinstance(item, str)]


def business_records(html, page_url, listing_class=None):
    page = DirectoryPage(listing_class)
    page.feed(html)
    found = {}
    attribution = f"Public website · {urlsplit(page_url).hostname}"
    if listing_class:
        for href, parts in page.links:
            name = " ".join("".join(parts).split())[:220]
            target = urljoin(page_url, href)
            if not name or urlsplit(target).scheme not in {"http", "https"}:
                continue
            key = hashlib.sha256(f"{name.casefold()}\n{target}".encode()).hexdigest()
            found[key] = Record(key, name, "company", "", None, page_url, attribution)
            if len(found) >= 100:
                break
        return tuple(found.values())
    for script in page.scripts:
        try:
            document = json.loads(script)
        except (ValueError, RecursionError):
            continue
        for item in entries(document):
            names = type_names(item.get("@type"))
            types = {name.casefold() for name in names}
            name = item.get("name")
            if not (types & ORGANIZATION_TYPES and isinstance(name, str) and name.strip()):
                continue
            address = item.get("address") or {}
            city = address.get("addressLocality", "") if isinstance(address, dict) else ""
            city = city.strip()[:160] if isinstance(city, str) else ""
            domain = website_domain(item.get("url"))
            identity = json.dumps([name.strip().casefold(), city.casefold(), domain,
                                   address.get("streetAddress") if isinstance(address, dict) else None], sort_keys=True)
            key = hashlib.sha256(identity.encode()).hexdigest()
            facts = [Fact("industry", "cafe" if kind.casefold() == "cafeorcoffeeshop" else kind[:100])
                     for kind in names if kind.casefold() in PHYSICAL_TYPES and kind.casefold() != "localbusiness"]
            if city:
                facts.append(Fact("geography", city))
            found[key] = Record(key, name.strip()[:220], "establishment" if types & PHYSICAL_TYPES else "company",
                                city, domain, page_url, attribution, tuple(facts))
            if len(found) >= 100:
                return tuple(found.values())
    return tuple(found.values())


class WebsiteSource:
    def __init__(self, identifier, name, url, listing_class=None):
        self.url = url
        self.listing_class = listing_class
        self.capabilities = Capability(f"web:{identifier}", name, "live", ("business directory",), (), url)
        self.request_count = 0

    def read(self, timeout):
        self.request_count += 2
        deadline = monotonic() + max(0, timeout)
        future = HTTP_POOL.submit(fetch_directory, self.url, deadline)
        try:
            page_url, html = future.result(timeout=max(0, timeout))
        except TimeoutError as exc:
            future.cancel()
            raise ToolError("timeout", "The public website request timed out.") from exc
        except (LookupError, ValueError, UnicodeError) as exc:
            raise ToolError("invalid_response", "The directory returned a page the app could not read.") from exc
        try:
            return business_records(html, page_url, self.listing_class)
        except (ValueError, RecursionError, UnicodeError) as exc:
            raise ToolError("invalid_response", "The directory returned invalid listing markup.") from exc

    def search(self, query, cursor, timeout):
        city = query.location.split(",")[0].casefold().strip()
        keyword = query.keyword.casefold()
        records = (record for record in self.read(timeout)
                   if (not record.locality or record.locality.casefold() == city)
                   and (not keyword or keyword in record.name.casefold()
                        or any(keyword in fact.value.casefold() for fact in record.facts if fact.key == "industry")))
        return SearchPage(tuple(records), None)

    def retrieve(self, external_id, timeout):
        raise ToolError("unsupported_operation", "Website evidence is collected during search.")
