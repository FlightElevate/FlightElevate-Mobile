/** An endorsement as the backend returns it (EndorsementController::format). Owned by the pilot. */
export type Endorsement = {
  id: number;
  code: string | null;
  title: string;
  far: string | null;
  category: string | null;
  text: string | null;
  /** True once signed: the wording and date are frozen. */
  textFinal: boolean;
  date: string | null;
  createdAt: string | null;
  signedAt: string | null;
  declinedAt: string | null;
  status: 'signed' | 'pending' | 'declined' | string;
  pilotId?: number | null;
  pilotName: string | null;
  requestedInstructorId?: number | null;
  requestedInstructorName: string | null;
  instructorName: string;
  instructorCert: string | null;
  instructorExp: string | null;
  /** PNG as a data URL, or null. */
  signature: string | null;
  guestSigner: boolean;
  orgName: string | null;
};

/** The website's lists. Everyone has Received; the server decides who gets the others. */
export type EndorsementView = 'received' | 'requests' | 'given' | 'org';

/** GET /endorsements/access */
export type EndorsementAccess = { can_sign: boolean; org_view: boolean };

/** What POST /endorsements takes (EndorsementController::store). */
export type NewEndorsement = {
  code: string;
  title: string;
  far: string | null;
  category: string;
  status_level: string | null;
  is_custom: boolean;
  text: string;
  values: Record<string, string>;
  date: string;
  pilotId: number | null;
  pilotName: string;
} & (
  | { status: 'pending'; requestedInstructorId: number }
  | { status: 'signed'; guestSigner: boolean; instructorName: string; instructorCert: string; instructorExp: string; signature: string }
);

export type Person = { id: number; name: string };
