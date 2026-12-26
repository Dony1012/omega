import { apiRequest } from './api'

export interface KycQueueItem {
  application_id: string
  user_id: string
  email: string
  full_name: string | null
  status: string
  submitted_at: string | null
  reviewed_at: string | null
  review_reason: string | null
  updated_at: string
  document_count: number
}

export interface KycApplicationDetail extends KycQueueItem {
  legal_data: {
    legalName: string
    dateOfBirth: string
    governmentIdType: string
    address: Record<string, string>
    additionalInformation: string
  }
  documents: Array<{
    id: string
    document_type: string
    content_type: string
    byte_length: number
    uploaded_at: string
  }>
}

export interface ComplianceAlert {
  id: string
  subject_user_id: string | null
  email: string | null
  full_name: string | null
  alert_type: string
  severity: string
  status: string
  summary: string
  evidence: Record<string, unknown>
  created_at: string
  resolved_at: string | null
  resolution_reason: string | null
}

export interface ComplianceCase {
  id: string
  case_reference: string
  case_type: string
  subject_user_id: string | null
  email: string | null
  full_name: string | null
  account_status: string | null
  risk_alert_id: string | null
  status: string
  severity: string
  summary: string
  evidence: Record<string, unknown>
  assigned_to: string | null
  opened_at: string
  updated_at: string
  closed_at: string | null
  closure_reason: string | null
}

export interface RegulatoryReport {
  id: string
  case_id: string | null
  case_reference: string | null
  report_type: string
  jurisdiction: string
  status: string
  external_reference: string | null
  approved_by: string | null
  submitted_by: string | null
  created_at: string
  submitted_at: string | null
  notes: string
}

export interface DataRetentionPolicy {
  id: string
  data_category: string
  jurisdiction: string
  retention_days: number | null
  legal_basis: string
  status: 'draft' | 'approved' | 'suspended'
  approved_by: string | null
  approved_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export function listKycApplications() {
  return apiRequest<KycQueueItem[]>('/api/admin/compliance/kyc')
}

export function getKycApplication(id: string) {
  return apiRequest<KycApplicationDetail>(`/api/admin/compliance/kyc/${encodeURIComponent(id)}`)
}

export async function downloadKycDocument(id: string) {
  const response = await fetch(`/api/admin/compliance/kyc-documents/${encodeURIComponent(id)}`, {
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const body = await response.json() as { error?: string; message?: string }
    throw new Error(body.error ?? body.message ?? `Document request failed (${response.status}).`)
  }
  return response.blob()
}

export function reviewKycApplication(id: string, input: { status: string; reason: string }) {
  return apiRequest(`/api/admin/compliance/kyc/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: JSON.stringify({ ...input, confirmDecision: 'REVIEW' }),
  })
}

export function listComplianceAlerts(status = 'open') {
  return apiRequest<ComplianceAlert[]>(`/api/admin/compliance/alerts?status=${encodeURIComponent(status)}`)
}

export function resolveComplianceAlert(id: string, input: { status: 'resolved' | 'dismissed'; reason: string }) {
  return apiRequest(`/api/admin/compliance/alerts/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ ...input, confirmDecision: 'CONFIRM' }),
  })
}

export function listComplianceCases(status = '') {
  return apiRequest<ComplianceCase[]>(`/api/admin/compliance/cases?status=${encodeURIComponent(status)}`)
}

export function updateComplianceCase(id: string, input: { status: string; reason: string }) {
  return apiRequest(`/api/admin/compliance/cases/${encodeURIComponent(id)}/update`, {
    method: 'POST',
    body: JSON.stringify({ ...input, confirmDecision: 'CONFIRM' }),
  })
}

export function changeCustomerAccountStatus(userId: string, input: { status: 'active' | 'suspended'; reason: string }) {
  return apiRequest(`/api/admin/compliance/accounts/${encodeURIComponent(userId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ ...input, confirmDecision: 'CONFIRM' }),
  })
}

export function listRegulatoryReports() {
  return apiRequest<RegulatoryReport[]>('/api/admin/compliance/reports')
}

export function createRegulatoryReport(input: {
  caseId: string
  reportType: string
  jurisdiction: string
  status: string
  externalReference: string
  notes: string
}) {
  return apiRequest<RegulatoryReport>('/api/admin/compliance/reports', {
    method: 'POST',
    body: JSON.stringify({ ...input, confirmDecision: input.status === 'submitted' ? 'CONFIRM' : undefined }),
  })
}

export function listDataRetentionPolicies() {
  return apiRequest<DataRetentionPolicy[]>('/api/admin/compliance/retention')
}

export function createDataRetentionPolicy(input: {
  dataCategory: string
  jurisdiction: string
  retentionDays: number | null
  legalBasis: string
  status: 'draft' | 'approved'
  reason: string
}) {
  return apiRequest<DataRetentionPolicy>('/api/admin/compliance/retention', {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      confirmDecision: input.status === 'approved' ? 'CONFIRM' : undefined,
    }),
  })
}

export function updateDataRetentionPolicy(id: string, input: { status: string; reason: string }) {
  return apiRequest(`/api/admin/compliance/retention/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ ...input, confirmDecision: 'CONFIRM' }),
  })
}
