/**
 * A pilot's own document. It is kept only on this phone: never sent to FlightElevate and never
 * seen by a school. School documents are a separate system, on the website.
 */
export type PersonalDocument = {
  id: string;
  /** Kind of document; a key of DOCUMENT_KINDS. */
  kind: string;
  title: string;
  notes: string | null;
  /** Dates are YYYY-MM-DD. The expiry is worked out from the other dates where the kind has a rule. */
  expiry_date: string | null;
  base_date: string | null;
  medical_class: string | null;
  exam_date: string | null;
  date_of_birth: string | null;
  /** File name inside the pilot's folder. Never a full path: iOS moves the app's folder on updates and restores. */
  file: string | null;
  file_size: number;
  created_at: string;
  updated_at: string;
};

export type DocumentFields = Omit<PersonalDocument, 'id' | 'file' | 'file_size' | 'created_at' | 'updated_at'>;
