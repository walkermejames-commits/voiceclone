import type {
  ConsentStatus,
  ProjectRecord,
  ReferenceNarrationAsset,
  VoiceProfile,
} from "../shared/types";
import { PublicError } from "./voice-gateway/errors";
import { sha256Hex } from "./voice-gateway/request-id";

export type ConsentUse = "enrollment" | "synthesis";

export type ConsentErrorCode =
  | "CONSENT_REQUIRED"
  | "CONSENT_REVOKED"
  | "CONSENT_DENIED"
  | "CONSENT_EXPIRED"
  | "REFERENCE_PERMISSION_REQUIRED"
  | "REFERENCE_NOT_LINKED";

export class ConsentPolicyError extends PublicError {
  constructor(code: ConsentErrorCode, message: string) {
    super(code, message, 403);
    this.name = "ConsentPolicyError";
  }
}

export interface ConsentSnapshot {
  intendedUse: ConsentUse;
  projectConsentConfirmed: boolean;
  profileId: string;
  profileConsentStatus: ConsentStatus;
  assetIds: string[];
  sourceHashes: string[];
  evidenceReferences: string[];
}

export interface ConsentDecision {
  ok: true;
  snapshot: ConsentSnapshot;
}

export interface ConsentEvaluationInput {
  project: ProjectRecord;
  voiceProfile: VoiceProfile;
  intendedUse: ConsentUse;
  referenceAssetIds?: string[];
  sourceHashes?: Record<string, string>;
}

function isExpired(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }
  const expires = Date.parse(value);
  return Number.isFinite(expires) && expires <= Date.now();
}

function requireEvidence(profile: VoiceProfile, assets: ReferenceNarrationAsset[]): string[] {
  const evidence: string[] = [];
  if (profile.consentEvidenceReference?.trim()) {
    evidence.push(profile.consentEvidenceReference.trim());
  }
  if (profile.consentConfirmedBy?.trim()) {
    evidence.push(`confirmedBy:${profile.consentConfirmedBy.trim()}`);
  }
  for (const asset of assets) {
    if (asset.permissionNotes.trim()) {
      evidence.push(asset.permissionNotes.trim());
    }
    if (asset.voiceSource.trim()) {
      evidence.push(`voiceSource:${asset.voiceSource.trim()}`);
    }
  }
  return evidence;
}

export function evaluateConsentPolicy(input: ConsentEvaluationInput): ConsentDecision {
  const { project, voiceProfile, intendedUse } = input;
  const requestedIds = input.referenceAssetIds ?? voiceProfile.referenceAssetIds;

  if (!project.consentConfirmedForVoiceReferences) {
    throw new ConsentPolicyError(
      "CONSENT_REQUIRED",
      "Confirm project rights/consent for cloned voices before enrollment or cloned synthesis.",
    );
  }

  if (voiceProfile.consentStatus === "denied") {
    throw new ConsentPolicyError("CONSENT_DENIED", "This voice profile is marked denied and cannot be used for cloning.");
  }
  if (voiceProfile.consentStatus === "reference-only" || voiceProfile.consentStatus === "unknown") {
    throw new ConsentPolicyError(
      "CONSENT_REQUIRED",
      "The selected voice profile does not have confirmed cloning consent.",
    );
  }
  if (voiceProfile.consentStatus !== "confirmed") {
    throw new ConsentPolicyError("CONSENT_REQUIRED", "The selected voice profile does not have confirmed cloning consent.");
  }
  if (voiceProfile.consentRevokedAt) {
    throw new ConsentPolicyError("CONSENT_REVOKED", "Consent for this voice profile has been revoked.");
  }
  if (isExpired(voiceProfile.consentExpiresAt)) {
    throw new ConsentPolicyError("CONSENT_EXPIRED", "Consent for this voice profile has expired.");
  }

  if (requestedIds.length === 0) {
    throw new ConsentPolicyError(
      "REFERENCE_PERMISSION_REQUIRED",
      "Link at least one consented cloning-source recording to this voice profile.",
    );
  }

  const assets: ReferenceNarrationAsset[] = [];
  for (const assetId of requestedIds) {
    if (!voiceProfile.referenceAssetIds.includes(assetId)) {
      throw new ConsentPolicyError(
        "REFERENCE_NOT_LINKED",
        "A requested reference recording is not linked to the selected voice profile.",
      );
    }
    const asset = project.referenceNarrationAssets.find((item) => item.id === assetId);
    if (!asset) {
      throw new ConsentPolicyError(
        "REFERENCE_NOT_LINKED",
        "A linked reference recording could not be found on this project.",
      );
    }
    if (asset.permissionStatus === "denied") {
      throw new ConsentPolicyError("CONSENT_DENIED", "A linked reference recording is marked denied.");
    }
    if (asset.permissionStatus === "reference-only" || asset.permissionStatus === "unknown") {
      throw new ConsentPolicyError(
        "REFERENCE_PERMISSION_REQUIRED",
        "Every linked reference recording must have confirmed permission for cloning.",
      );
    }
    if (asset.permissionStatus !== "confirmed") {
      throw new ConsentPolicyError(
        "REFERENCE_PERMISSION_REQUIRED",
        "Every linked reference recording must have confirmed permission for cloning.",
      );
    }
    if (asset.assetType === "reference-only" || asset.assetType !== "cloning-source") {
      throw new ConsentPolicyError(
        "REFERENCE_PERMISSION_REQUIRED",
        "Only recordings marked as cloning sources can be used for enrollment or cloned synthesis.",
      );
    }
    if (!asset.voiceSource.trim() || !asset.intendedUse.trim()) {
      throw new ConsentPolicyError(
        "CONSENT_REQUIRED",
        "Each cloning source needs a voice owner/source and intended use.",
      );
    }
    assets.push(asset);
  }

  const evidence = requireEvidence(voiceProfile, assets);
  if (evidence.length === 0) {
    throw new ConsentPolicyError(
      "CONSENT_REQUIRED",
      "Record consent evidence on the voice profile or each cloning-source recording.",
    );
  }

  return {
    ok: true,
    snapshot: {
      intendedUse,
      projectConsentConfirmed: true,
      profileId: voiceProfile.id,
      profileConsentStatus: voiceProfile.consentStatus,
      assetIds: assets.map((asset) => asset.id),
      sourceHashes: assets.map((asset) => input.sourceHashes?.[asset.id] ?? sha256Hex(asset.id)),
      evidenceReferences: evidence.map((item) => item.slice(0, 200)),
    },
  };
}

export function cloningConsentRequired(engineId: string, mode: string, supportsVoiceCloning: boolean): boolean {
  return supportsVoiceCloning || mode === "cloned-local" || engineId === "local-clone-placeholder";
}
