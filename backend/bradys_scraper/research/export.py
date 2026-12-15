import re
from io import BytesIO
from xml.etree.ElementTree import Element, SubElement, tostring
from zipfile import ZIP_DEFLATED, ZipFile


SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
INVALID_XML = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")
HEADERS = ("Company", "Status", "Fit score", "Evidence coverage (%)", "Confidence", "Location",
           "Business category", "Sources", "Record mode", "Establishments", "Operator decision", "Review note",
           "Google Maps directory listing", "Google Maps search", "LinkedIn organization page")
EXPORTABLE_SOURCES = {"live": {"fsa", "open_directory", "gleif"}, "fixture": {"google_maps", "linkedin", "demo"}}
SOURCE_NAMES = {"fsa": "Food Standards Agency (Open Government Licence v3.0)",
                "google_maps": "Google Maps demo", "linkedin": "LinkedIn demo", "open_directory": "Wikidata (CC0)",
                "gleif": "GLEIF LEI reference data", "demo": "Demo data"}


def can_export(sources, mode):
    allowed = EXPORTABLE_SOURCES["live" if mode == "live" else "fixture"]
    return all(source in allowed or mode == "live" and source.startswith("web:") for source in sources)


def workbook(leads, mode: str) -> bytes:
    sheet = Element("worksheet", xmlns=SHEET_NS)
    SubElement(sheet, "dimension", ref=f"A1:O{len(leads) + 1}")
    views = SubElement(sheet, "sheetViews")
    view = SubElement(views, "sheetView", workbookViewId="0")
    SubElement(view, "pane", ySplit="1", topLeftCell="A2", activePane="bottomLeft", state="frozen")
    columns = SubElement(sheet, "cols")
    for column, width in enumerate((34, 27, 12, 24, 15, 23, 30, 29, 15, 17, 21, 42, 42, 42, 42), 1):
        SubElement(columns, "col", min=str(column), max=str(column), width=str(width), customWidth="1")
    data = SubElement(sheet, "sheetData")
    values = [HEADERS]
    for lead in leads:
        feedback = lead.get("feedback") or {}
        links = lead.get("directory_links") or {}
        values.append((lead["name"], lead["status"], lead["score"], lead["coverage"], lead["confidence"],
                       ", ".join(lead["loc"]), ", ".join(lead["categories"]),
                       ", ".join(SOURCE_NAMES.get(item) or lead.get("source_names", {}).get(item, "Public website")
                                 for item in lead["sources"]),
                       "Live" if mode == "live" else "Demo", lead["branches"],
                       feedback.get("disposition"), feedback.get("note"), links.get("maps_listing"),
                       links.get("maps_search"), links.get("linkedin_page")))
    for index, row in enumerate(values, 1):
        record = SubElement(data, "row", r=str(index))
        for column, value in enumerate(row):
            ref = f"{chr(65 + column)}{index}"
            if isinstance(value, (int, float)):
                SubElement(SubElement(record, "c", r=ref, t="n"), "v").text = str(value)
            else:
                cell = SubElement(record, "c", r=ref, t="inlineStr")
                node = SubElement(SubElement(cell, "is"), "t", {"{http://www.w3.org/XML/1998/namespace}space": "preserve"})
                # Inline strings prevent spreadsheet formula execution from company names or notes.
                node.text = INVALID_XML.sub("", str(value or ""))[:32767]
    SubElement(sheet, "autoFilter", ref=f"A1:O{len(values)}")
    output = BytesIO()
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                         '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                         '<Default Extension="xml" ContentType="application/xml"/>'
                         '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                         '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                         '</Types>')
        package_rel = "http://schemas.openxmlformats.org/package/2006/relationships"
        archive.writestr("_rels/.rels", f'<Relationships xmlns="{package_rel}">'
                         f'<Relationship Id="rId1" Type="{REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        archive.writestr("xl/workbook.xml", f'<workbook xmlns="{SHEET_NS}" xmlns:r="{REL_NS}">'
                         '<sheets><sheet name="Ranked leads" sheetId="1" r:id="rId1"/></sheets></workbook>')
        archive.writestr("xl/_rels/workbook.xml.rels", f'<Relationships xmlns="{package_rel}">'
                         f'<Relationship Id="rId1" Type="{REL_NS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        archive.writestr("xl/worksheets/sheet1.xml", tostring(sheet, encoding="utf-8", xml_declaration=True))
    return output.getvalue()
