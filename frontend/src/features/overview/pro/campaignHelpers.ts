import type { Campaign } from '../../../shared/api/types'

export const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
export const matches = (value: string, query: string) => value.toLowerCase().includes(query.trim().toLowerCase())
export const sourcesFor = (campaign: Campaign) => campaign.research_sources || campaign.sources
export const campaignUrl = (campaign: Campaign) => `#${campaign.state === 'Draft' ? 'draft' : 'campaign'}/${campaign.id}`
export const isRunning = (campaign: Campaign) => campaign.state === 'Running' || campaign.state === 'Planning'
