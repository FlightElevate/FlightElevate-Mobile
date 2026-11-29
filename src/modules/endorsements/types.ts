/** An endorsement as the backend returns it (EndorsementController::format). Owned by the pilot. */
export type Endorsement = {
  id: number;
  code: string | null;
  title: string;
  far: string | null;
  category: string | null;
  text: string;
  /** True once signed: the wording and date are frozen. */
  textFinal: boolean;
  date: string | null;
  createdAt: string | null;
  signedAt: string | null;
  declinedAt: string | null;
  status: 'signed' | 'pending' | 'declined' | string;
  pilotName: string | null;
  requestedInstructorName: string | null;
  instructorName: string;
  instructorCert: string | null;
  instructorExp: string | null;
  /** PNG as a data URL, or null. */
  signature: string | null;
  guestSigner: boolean;
  orgName: string | null;
};
