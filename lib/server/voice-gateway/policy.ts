import type { ProjectRecord, ReferenceNarrationAsset, VoiceProfile } from "@/lib/shared/types";
import { GatewayError } from "./client";

export function assertEligibleForClone(project: ProjectRecord, profile: VoiceProfile, assets: ReferenceNarrationAsset[], use: "enrollment" | "synthesis") {
  if (!project.consentConfirmedForVoiceReferences || profile.consentStatus !== "confirmed") throw new GatewayError("CONSENT_REQUIRED", "Confirmed consent is required before voice enrollment or synthesis.");
  if (profile.consent?.status === "revoked") throw new GatewayError("CONSENT_REVOKED", "This voice profile has been revoked.");
  if (profile.consent?.expiresAt && new Date(profile.consent.expiresAt).getTime() <= Date.now()) throw new GatewayError("CONSENT_EXPIRED", "This voice profile's consent has expired.");
  if (!profile.consent?.evidenceReference || !profile.consent.subjectName || !profile.consent.confirmedBy) throw new GatewayError("CONSENT_REQUIRED", "Consent evidence, subject, and confirmer must be recorded.");
  if (!profile.consent.allowedUses.includes(use)) throw new GatewayError("CONSENT_REQUIRED", `Consent does not permit ${use}.`);
  if (!assets.length || assets.some((asset) => asset.assetType !== "cloning-source" || asset.permissionStatus !== "confirmed" || !asset.intendedUse.trim())) throw new GatewayError("REFERENCE_PERMISSION_REQUIRED", "Every enrolled asset must be a confirmed cloning source with an intended use.");
}
