export { AuthError, extractBearerToken, verifyAccessToken } from "./auth.js";
export type { AuthErrorCode, VerifiedUser } from "./auth.js";

export { createUserClient } from "./client.js";
export type { SupabaseConfig } from "./client.js";

export { getManagedVenues } from "./context.js";
export type { ManagedVenue, Perm } from "./context.js";


export { ConversationError, createConversationStore } from "./conversations.js";
export type {
  Conversation,
  ConversationErrorCode,
  ConversationStore,
  MessageProposal,
  MessageToolCall,
  MessageRole,
  MessageStatus,
  StoredMessage,
} from "./conversations.js";

export { createProposalStore, ProposalError } from "./proposals.js";
export type { ProposalErrorCode, ProposalListOptions, ProposalPage, ProposalStore } from "./proposals.js";
export type {
  ApproveResult,
  ProposalAssignment,
  ProposalConflict,
  ProposalShift,
  ProposalStatus,
  ProposalSummary,
  ProposalUncovered,
  ProposalView,
  ProposalWarning,
} from "@copilot/contracts";

export {
  findWeekTemplate,
  prepareWeek,
  PrepareError,
  readRoleNames,
  readTemplates,
  readWeekTemplates,
} from "./prepare.js";
export type {
  NothingReason,
  PrepareErrorCode,
  PrepareWeekInput,
  PrepareWeekResult,
  ProposalSource,
  WeekTemplateRow,
} from "./prepare.js";

export { ChangeError, changeProposal, dayOfWeek, findPerson } from "./change.js";
export type { ChangeErrorCode, ChangeProposalInput, ChangeProposalResult, ProposalChange } from "./change.js";

export { findReplacements, ReplacementError } from "./replacements.js";
export type { FindReplacementsInput, FindReplacementsResult, ReplacementCandidate, ReplacementErrorCode } from "./replacements.js";
