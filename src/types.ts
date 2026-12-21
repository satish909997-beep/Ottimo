export type InquiryStatus =
  | ''
  | 'Prospect'
  | 'Follow Up 1'
  | 'Follow Up 2'
  | 'Follow Up 3'
  | 'Won'
  | 'Lost';

export type DrawingStatus = 'Not Started' | 'In Progress' | 'Completed';
export type PriorityLevel = 'High' | 'Medium' | 'Low';
export type HoldStatus = 'Active' | 'On Hold';
export type FinishesStatus = 'Not Selected' | 'Selected';
export type FeedbackValue = '' | 'APPROVED' | 'R4' | 'R3' | 'R2' | 'R1';
export type ProductionStatus = 'Select' | 'Sent to Production';
export type AttachmentStage = 'Original' | 'V1' | 'V2' | 'V3' | 'V4' | 'V5';

export const STATUS_OPTIONS: Exclude<InquiryStatus, ''>[] = [
  'Prospect',
  'Follow Up 1',
  'Follow Up 2',
  'Follow Up 3',
  'Won',
  'Lost',
];

export const DRAWING_STATUS_OPTIONS: DrawingStatus[] = [
  'Not Started',
  'In Progress',
  'Completed',
];

export const PRIORITY_OPTIONS: PriorityLevel[] = ['High', 'Medium', 'Low'];
export const HOLD_OPTIONS: HoldStatus[] = ['Active', 'On Hold'];
export const FINISHES_OPTIONS: FinishesStatus[] = ['Not Selected', 'Selected'];
export const FEEDBACK_OPTIONS: Exclude<FeedbackValue, ''>[] = [
  'APPROVED',
  'R4',
  'R3',
  'R2',
  'R1',
];
export const STAGE_OPTIONS: AttachmentStage[] = [
  'Original',
  'V1',
  'V2',
  'V3',
  'V4',
  'V5',
];

export const SUPER_ADMIN_EMAIL = 'satish909997@gmail.com';
export const PHONE_REGEX = /^[0-9]{10}$/;

export interface AttachmentHistoryEntry {
  name: string;
  url: string;
  stage: AttachmentStage;
  timestamp: string;
}

export interface ItemImageEntry {
  id: string;
  name: string;
  url: string;
}

export interface PortalUser {
  id: string;
  name: string;
  email?: string;
  hasPassword?: boolean;
  sales: boolean;
  designer: boolean;
  drafting: boolean;
  fullAccess: boolean;
  draftAdmin: boolean;
  canDeleteInquiries: boolean;
  disabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppSettings {
  companyName: string;
  leadSources: string[];
  nextInquirySno: number;
  nextDesignSno: number;
  updatedAt?: unknown;
}

export interface Inquiry {
  id: string;
  sNo: number;
  clientName: string;
  contactNumber: string;
  email: string;
  leadSource: string;
  submitter: string;
  status: InquiryStatus;
  boqFinalization: 'Yes' | 'No';
  boqAttachmentUrl: string;
  boqAttachmentName: string;
  piShared: 'Yes' | 'No';
  piAttachmentUrl: string;
  piAttachmentName: string;
  boqSharedDesign: string; // Project Handler
  projectCode: string;
  pocName: string;
  pocNumber: string;
  entryDate: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DesignItem {
  id: string;
  sno: number;
  projectCode: string;
  clientName: string;
  dispatchDate: string; // Project Handover Date (YYYY-MM-DD)
  area: string;
  item: string;
  qty: number | null;
  finishes: FinishesStatus;
  startDwg: 'Not Started' | 'Start';
  assignTo: string;
  drawingStatus: DrawingStatus;
  feedback: FeedbackValue;
  checkedBy: string;
  startDate: string;
  endDate: string;
  sentToProduction: ProductionStatus;
  remark: string;
  designer: string; // Project Lead
  feedbackDate: string;
  drawingNo: string;
  jobCardLink: string;
  comments: string;
  priority: PriorityLevel;
  itemDispatchDate: string; // YYYY-MM-DD
  holdStatus: HoldStatus;
  designerCheck: boolean;
  attachmentUrl: string;
  attachmentName: string;
  attachmentStage: string;
  attachmentHistory: AttachmentHistoryEntry[];
  itemImages: ItemImageEntry[];
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeedbackLog {
  id: string;
  itemId: string;
  sno: number;
  clientName: string;
  item: string;
  oldFeedback: string;
  newFeedback: string;
  changedBy: string;
  createdByUid: string;
  createdAt?: unknown;
}

export type PortalTab = 'sales' | 'designer' | 'drafting' | 'users';

export interface ActiveSession {
  uid: string;
  email: string;
  name: string;
  isSuperAdmin: boolean;
  isAdmin: boolean; // super admin or fullAccess
  fullAccess: boolean;
  sales: boolean;
  designer: boolean;
  drafting: boolean;
  draftAdmin: boolean;
  canDeleteInquiries: boolean;
  viewingAs?: PortalUser | null;
  authorized: boolean;
  disabled: boolean;
}
