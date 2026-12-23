// Copied from the website (src/data/EndorsementTemplates.js). Keep the two the same.
// Endorsement template library — AC 61-65K (11/14/25), Appendix A "Sample Endorsements", all 96 entries.
//
// Statement wording is copied from the AC's sample endorsements. {{token}} placeholders replace the AC's
// [bracketed] blanks. The fields shown in the wizard are derived automatically from the tokens in the text,
// so the text is the single source of truth. The pilot's name ({{student}}) is always asked for first.
//
// issuer: who the AC says may give the endorsement. 'instructor' is the default. Others are shown to the
//         user as a note; they are NOT enforced by the app yet.
// note:   the AC's own guidance for that endorsement, shown in the wizard.

// [code, category, title, far, text, extras]
type Extras = { issuer?: string; note?: string };
type TemplateRow = [code: string, category: string, title: string, far: string, text: string, extras?: Extras];

const rows: TemplateRow[] = [
  ['A.1', 'Prerequisites', 'Prerequisites for practical test', '14 CFR § 61.39(a)(6)(i) and (ii)',
    'I certify that {{student}} has received and logged training time within 2 calendar months preceding the month of application in preparation for the practical test and they are prepared for the required practical test for the issuance of {{certificate}} certificate.'],
  ['A.2', 'Prerequisites', 'Review of deficiencies identified on airman knowledge test', '14 CFR § 61.39(a)(6)(iii), as required',
    'I certify that {{student}} has demonstrated satisfactory knowledge of the subject areas in which they were deficient on the {{testname}} airman knowledge test.'],

  ['A.3', 'Student Pilot', 'Pre-solo aeronautical knowledge', '14 CFR § 61.87(b)',
    'I certify that {{student}} has satisfactorily completed the pre-solo knowledge test of 14 CFR § 61.87(b) for the {{aircraft}} aircraft.'],
  ['A.4', 'Student Pilot', 'Pre-solo flight training', '14 CFR § 61.87(c)(1) and (2)',
    'I certify that {{student}} has received and logged pre-solo flight training for the maneuvers and procedures that are appropriate to the {{aircraft}} aircraft. I have determined they have demonstrated satisfactory proficiency and safety on the maneuvers and procedures required by 14 CFR § 61.87 in this or similar make and model of aircraft to be flown.'],
  ['A.5', 'Student Pilot', 'Pre-solo flight training at night', '14 CFR § 61.87(o)',
    'I certify that {{student}} has received flight training at night on night flying procedures that include takeoffs, approaches, landings, and go-arounds at night at the {{airport}} airport where the solo flight will be conducted; navigation training at night in the vicinity of the {{airport}} airport where the solo flight will be conducted. This endorsement expires 90 calendar days from the date the flight training at night was received.',
    { note: 'Flight training must be received within the 90-calendar-day period preceding the date of the flight.' }],
  ['A.6', 'Student Pilot', 'Solo flight (first 90-calendar-day period)', '14 CFR § 61.87(n)',
    'I certify that {{student}} has received the required training to qualify for solo flying. I have determined they meet the applicable requirements of 14 CFR § 61.87(n) and are proficient to make solo flights in {{aircraft}}.'],
  ['A.7', 'Student Pilot', 'Solo flight (each additional 90-calendar-day period)', '14 CFR § 61.87(p)',
    'I certify that {{student}} has received the required training to qualify for solo flying. I have determined that they meet the applicable requirements of 14 CFR § 61.87(p) and are proficient to make solo flights in {{aircraft}}.'],
  ['A.8', 'Student Pilot', 'Solo takeoffs and landings at another airport within 25 NM', '14 CFR § 61.93(b)(1)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.93(b)(1). I have determined that they are proficient to practice solo takeoffs and landings at {{airport}}. The takeoffs and landings at {{airport}} are subject to the following conditions: {{conditionsNone}}'],
  ['A.9', 'Student Pilot', 'Solo cross-country flight', '14 CFR § 61.93(c)(1) and (2)',
    'I certify that {{student}} has received the required solo cross-country training. I find they have met the applicable requirements of 14 CFR § 61.93 and are proficient to make solo cross-country flights in a {{aircraft}} aircraft, {{category}}.'],
  ['A.10', 'Student Pilot', 'Solo cross-country flight (specific flight)', '14 CFR § 61.93(c)(3)',
    'I have reviewed the cross-country planning of {{student}}. I find the planning and preparation to be correct to make the solo flight from {{origin}} to {{origin}} via {{route}} with landings at {{landings}} in a {{aircraft}} aircraft on {{flightdate}}. {{conditions}}'],
  ['A.11', 'Student Pilot', 'Repeated solo cross-country flights, not more than 50 NM', '14 CFR § 61.93(b)(2)',
    'I certify that {{student}} has received the required training in both directions between and at both {{airports}}. I have determined that they are proficient of 14 CFR § 61.93(b)(2) to conduct repeated solo cross-country flights over that route, subject to the following conditions: {{conditionsNone}}'],
  ['A.12', 'Student Pilot', 'Solo flight in Class B airspace', '14 CFR § 61.95(a)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.95(a). I have determined they are proficient to conduct solo flights in {{airspace}} airspace. {{conditions}}'],
  ['A.13', 'Student Pilot', 'Solo flight to, from, or at an airport in Class B airspace', '14 CFR §§ 61.95(b) and 91.131(b)(1)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.95(b)(1). I have determined that they are proficient to conduct solo flight operations at {{airport}}. {{conditions}}'],
  ['A.14', 'Student Pilot', 'U.S. citizenship endorsement recommended by TSA', '49 CFR § 1552.15(c)',
    'I certify that {{student}} has presented me a {{document}} establishing that they are a U.S. citizen or national in accordance with 49 CFR § 1552.7(a).',
    { note: 'The flight instructor must keep a copy of the documents used to provide proof of citizenship for 5 years, or make this endorsement in the student’s logbook and the instructor’s logbook or other record used to record flight student endorsements.' }],

  ['A.15', 'Sport/Recreational Track', 'Solo flight in Class B, C, and D airspace', '14 CFR § 61.94(a)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.94(a). I have determined they are proficient to conduct solo flights in {{airspace}} airspace and authorized to operate to, from, through, and at {{airport}}. {{conditions}}'],
  ['A.16', 'Sport/Recreational Track', 'Solo flight to, from, or at an airport in Class B, C, or D airspace or with an operational control tower', '14 CFR §§ 61.94(a) and 91.131(b)(1)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.94(a)(1). I have determined that they are proficient to conduct solo flight operations at {{airport}}. {{conditions}}'],

  ['A.17', 'Sport Pilot', 'Aeronautical knowledge test', '14 CFR §§ 61.35(a)(1) and 61.309',
    'I certify that {{student}} has received the required aeronautical knowledge training of 14 CFR § 61.309. I have determined that they are prepared for the {{testname}} knowledge test.'],
  ['A.18', 'Sport Pilot', 'Taking flight proficiency check for different category or class', '14 CFR §§ 61.309 and 61.311',
    'I certify that {{student}} has received the required training in accordance with 14 CFR §§ 61.309 and 61.311 and have determined that they are prepared for the {{testname}} proficiency check.',
    { note: 'Cannot be provided to applicants seeking an airplane or helicopter privilege. Must accomplish a practical test, 14 CFR § 61.321(b).' }],
  ['A.19', 'Sport Pilot', 'Passing flight proficiency check for different category or class', '14 CFR §§ 61.309 and 61.311',
    'I certify that {{student}} has met the requirements of 14 CFR §§ 61.309 and 61.311, and I have determined them proficient to act as pilot in command of {{catclass}} aircraft.',
    { note: 'Cannot be provided to applicants seeking an airplane or helicopter privilege. Must accomplish a practical test, 14 CFR § 61.321(b).' }],
  ['A.20', 'Sport Pilot', 'Taking sport pilot practical test', '14 CFR §§ 61.309, 61.311, and 61.313',
    'I certify that {{student}} has received the training required in accordance with 14 CFR §§ 61.309 and 61.311 and met the aeronautical experience requirements of 14 CFR § 61.313. I have determined that they are prepared for the {{testtype}} practical test.',
    { note: 'This practical test endorsement is required in addition to the 14 CFR § 61.39 endorsements (A.1 and A.2).' }],
  ['A.21', 'Sport Pilot', 'Passing a sport pilot practical test', '14 CFR §§ 61.309, 61.311, and 61.313',
    'I certify that {{student}} has met the requirements of 14 CFR §§ 61.309, 61.311, and 61.313, and I have determined them proficient to act as pilot in command of {{catclass}} aircraft.',
    { issuer: 'examiner', note: 'Required by 14 CFR § 61.317 and issued by an examiner.' }],
  ['A.22', 'Sport Pilot', 'Passing a sport pilot practical test with a simplified flight controls limitation', '14 CFR § 61.45(g)(4)(ii)',
    'I certify that {{student}} has successfully completed the practical test in {{catclassmodel}} with simplified flight controls designation and is authorized to act as pilot in command in {{catclass}} limited to {{model}} with simplified flight controls designation.',
    { issuer: 'examiner', note: 'Required by 14 CFR § 61.45 and issued by an examiner. New in MOSAIC (2025).' }],
  ['A.23', 'Sport Pilot', 'Class B, C, or D airspace; airports in or with a control tower', '14 CFR § 61.325',
    'I certify that {{student}} has received the required training of 14 CFR § 61.325. I have determined they are proficient to conduct operations in Class B, C, or D airspace; at an airport located in Class B, C, or D airspace; or to, from, through, or at an airport having an operational control tower.'],
  ['A.24', 'Sport Pilot', 'Aircraft with VH less than or equal to 87 KCAS', '14 CFR § 61.327',
    'I certify that {{student}} has received the required training in accordance with 14 CFR § 61.327(a) in a {{aircraft}} aircraft. I have determined them proficient to act as pilot in command of an aircraft that has a VH less than or equal to 87 KCAS.'],
  ['A.25', 'Sport Pilot', 'Aircraft with VH greater than 87 KCAS', '14 CFR § 61.327',
    'I certify that {{student}} has received the required training in accordance with 14 CFR § 61.327(b) in a {{aircraft}} aircraft. I have determined them proficient to act as pilot in command of an aircraft that has a VH greater than 87 KCAS.',
    { note: 'New in MOSAIC (2025).' }],
  ['A.26', 'Sport Pilot', 'Flight training at night', '14 CFR § 61.329',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training at night in a {{catclass}} aircraft. I have determined they meet all of the requirements of 14 CFR § 61.329(a) and are proficient to operate as a sport pilot at night.',
    { note: 'New in MOSAIC (2025).' }],
  ['A.27', 'Sport Pilot', 'PIC in an aircraft with retractable landing gear', '14 CFR § 61.331(a)',
    'I certify that {{student}}, {{certnum}}, has received the required training of 14 CFR § 61.331(a) in an aircraft with retractable landing gear. I have determined that they are proficient in the operation of an aircraft with retractable landing gear when exercising their sport pilot privileges.',
    { note: 'New in MOSAIC (2025).' }],
  ['A.28', 'Sport Pilot', 'PIC in an airplane with a manual controllable pitch propeller', '14 CFR § 61.331(b)',
    'I certify that {{student}}, {{certnum}}, has received the required training of 14 CFR § 61.331(b) in an airplane with a controllable pitch propeller. I have determined that they are proficient in the operation of an airplane with a controllable pitch propeller when exercising their sport pilot privileges.',
    { note: 'New in MOSAIC (2025).' }],

  ['A.29', 'Recreational Pilot', 'Aeronautical knowledge test', '14 CFR §§ 61.35(a)(1), 61.96(b)(3), and 61.97(b)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.97(b). I have determined that they are prepared for the {{testname}} knowledge test.'],
  ['A.30', 'Recreational Pilot', 'Flight proficiency / practical test', '14 CFR §§ 61.96(b)(5), 61.98(a) and (b), and 61.99',
    'I certify that {{student}} has received the required training of 14 CFR §§ 61.98(b) and 61.99. I have determined that they are prepared for the {{testname}} practical test.',
    { note: 'This practical test endorsement is required in addition to the 14 CFR § 61.39 endorsements (A.1 and A.2).' }],
  ['A.31', 'Recreational Pilot', 'Operate within 50 NM of the airport where training was received', '14 CFR § 61.101(b)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.101(b). I have determined that they are competent to operate at the {{airport}}.'],
  ['A.32', 'Recreational Pilot', 'Act as PIC on a flight exceeding 50 NM of the departure airport', '14 CFR § 61.101(c)',
    'I certify that {{student}} has received the required cross-country training of 14 CFR § 61.101(c). I have determined that they are proficient in cross-country flying of 14 CFR part 61 subpart E.'],
  ['A.33', 'Recreational Pilot', 'Less than 400 flight hours and no logged PIC time in preceding 180 days', '14 CFR § 61.101(g)',
    'I certify that {{student}} has received the required 180-day recurrent training of 14 CFR § 61.101(g) in a {{aircraft}} aircraft. I have determined them proficient to act as pilot in command of that aircraft.'],
  ['A.34', 'Recreational Pilot', 'Solo flights for an additional certificate or rating under instructor supervision', '14 CFR § 61.101(j)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.87 in a {{aircraft}} aircraft. I have determined they are prepared to conduct a solo flight on {{flightdate}} under the following conditions: {{conditionsList}}'],
  ['A.35', 'Recreational Pilot', 'Class B, C, or D airspace; airports in or with a control tower', '14 CFR § 61.101(d)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.101(d). I have determined they are proficient to conduct operations in Class B, C, or D airspace; at an airport located in Class B, C, or D airspace; or to, from, through, or at an airport having an operational control tower.'],

  ['A.36', 'Private Pilot', 'Aeronautical knowledge test', '14 CFR §§ 61.35(a)(1), 61.103(d), and 61.105',
    'I certify that {{student}} has received the required training in accordance with 14 CFR § 61.105. I have determined they are prepared for the {{testname}} knowledge test.'],
  ['A.37', 'Private Pilot', 'Flight proficiency / practical test', '14 CFR §§ 61.103(f), 61.107(b), and 61.109',
    'I certify that {{student}} has received the required training in accordance with 14 CFR §§ 61.107 and 61.109. I have determined they are prepared for the {{testname}} practical test.',
    { note: 'This practical test endorsement is required in addition to the 14 CFR § 61.39 endorsements (A.1 and A.2).' }],
  ['A.38', 'Commercial Pilot', 'Aeronautical knowledge test', '14 CFR §§ 61.35(a)(1), 61.123(c), and 61.125',
    'I certify that {{student}} has received the required training of 14 CFR § 61.125. I have determined that they are prepared for the {{testname}} knowledge test.'],
  ['A.39', 'Commercial Pilot', 'Flight proficiency / practical test', '14 CFR §§ 61.123(e), 61.127, and 61.129',
    'I certify that {{student}} has received the required training of 14 CFR §§ 61.127 and 61.129. I have determined that they are prepared for the {{testname}} practical test.',
    { note: 'This practical test endorsement is required in addition to the 14 CFR § 61.39 endorsements (A.1 and A.2).' }],

  ['A.40', 'ATP', 'Restricted privileges ATP certificate, AMEL rating', '14 CFR § 61.160',
    'The {{institution}} certifies that the recipient of this degree has successfully completed all of the aviation coursework requirements of 14 CFR § 61.160{{subsection}} and therefore meets the academic eligibility requirements of 14 CFR § 61.160{{subsection}}.',
    { issuer: 'institution', note: 'Can only be provided by an authorized institution of higher education in accordance with its Letter of Authorization (see AC 61-139).' }],
  ['A.41', 'ATP', 'ATP Certification Training Program (CTP)', '14 CFR § 61.153(e)',
    'The applicant named above has successfully completed the Airline Transport Pilot Certification Training Program as required by 14 CFR § 61.156, and therefore has met the prerequisite required by 14 CFR § 61.35(a)(2) for the Airline Transport Pilot Multiengine Airplane Knowledge Test.',
    { issuer: 'institution', note: 'Only provided by an approved ATP CTP training provider and found on the graduation certificate (see AC 61-138).' }],

  ['A.42', 'Instrument Rating', 'Aeronautical knowledge test', '14 CFR §§ 61.35(a)(1) and 61.65(a) and (b)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.65(b). I have determined that they are prepared for the Instrument–{{ratingcat}} knowledge test.'],
  ['A.43', 'Instrument Rating', 'Flight proficiency / practical test', '14 CFR § 61.65(a)(6)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.65(c) and (d). I have determined they are prepared for the Instrument–{{ratingcat}} practical test.'],
  ['A.44', 'Instrument Rating', 'Prerequisites for instrument practical tests', '14 CFR § 61.39(a)',
    'I certify that {{student}} has received and logged the required flight time/training of 14 CFR § 61.39(a) in preparation for the practical test within 2 calendar months preceding the date of the test and has satisfactory knowledge of the subject areas in which they were shown to be deficient by the FAA Airman Knowledge Test Report. I have determined they are prepared for the Instrument–{{ratingcat}} practical test.'],

  ['A.45', 'Flight Instructor', 'Fundamentals of instructing knowledge test', '14 CFR § 61.183(d)',
    'I certify that {{student}} has received the required fundamentals of instruction training of 14 CFR § 61.185(a)(1). I have determined that they are prepared for the Fundamentals of Instructing knowledge test.'],
  ['A.46', 'Flight Instructor', 'Flight instructor aeronautical knowledge test', '14 CFR § 61.183(f)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.185(a){{subpara}}. I have determined that they are prepared for the {{testname}} knowledge test.'],
  ['A.47', 'Flight Instructor', 'Flight instructor ground and flight proficiency / practical test', '14 CFR § 61.183(g)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.187(b). I have determined that they are prepared for the certificated flight instructor – {{catclass}} practical test.',
    { note: 'This practical test endorsement is required in addition to the 14 CFR § 61.39 endorsements (A.1 and A.2).' }],
  ['A.48', 'Flight Instructor', 'Flight instructor certificate with instrument rating / practical test', '14 CFR §§ 61.183(g) and 61.187(a) and (b)(7)',
    'I certify that {{student}} has received the required certificated flight instructor - instrument training of 14 CFR § 61.187(b)(7). I have determined they are prepared for the certificated flight instructor - instrument–{{ratingcat}} practical test.',
    { note: 'This practical test endorsement is required in addition to the 14 CFR § 61.39 endorsements (A.1 and A.2).' }],
  ['A.49', 'Flight Instructor', 'Spin training', '14 CFR § 61.183(i)(1)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.183(i) in {{spinaircraft}}. I have determined that they are competent and possess instructional proficiency in stall awareness, spin entry, spins, and spin recovery procedures.',
    { note: 'Only required of flight instructor airplane and flight instructor glider applicants.' }],
  ['A.50', 'Flight Instructor', 'Helicopter touchdown autorotation', 'FAA-S-8081-7',
    'I certify that {{student}} has received training in straight-in autorotations in a single engine helicopter and autorotation with turns in a single engine helicopter to include touchdown. I have determined that they are competent in instructional knowledge relating to the elements, common errors, performance, and correction of common errors related to straight-in autorotations in a single engine helicopter and autorotation with turns in a single engine helicopter.'],

  ['A.51', 'Sport Pilot CFI', 'Fundamentals of instructing knowledge test', '14 CFR § 61.405(a)(1)',
    'I certify that {{student}} has received the required training in accordance with 14 CFR § 61.405(a)(1). I have determined that they are prepared for the Fundamentals of Instructing knowledge test.'],
  ['A.52', 'Sport Pilot CFI', 'Sport pilot flight instructor aeronautical knowledge test', '14 CFR §§ 61.35(a)(1) and 61.405(a)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.405(a)(2). I have determined that they are prepared for the {{testname}}.'],
  ['A.53', 'Sport Pilot CFI', 'Proficiency check for additional category/class (taking)', '14 CFR §§ 61.409 and 61.419',
    'I certify that {{student}} has received the required training in accordance with 14 CFR §§ 61.409 and 61.419 and have determined that they are prepared for a proficiency check for the flight instructor with a sport pilot rating in a {{catclass}}.',
    { note: 'Cannot be provided to applicants seeking an airplane or helicopter privilege. Must successfully accomplish a practical test per 14 CFR § 61.419(e).' }],
  ['A.54', 'Sport Pilot CFI', 'Proficiency check completion for additional category/class', '14 CFR §§ 61.409 and 61.419',
    'I certify that {{student}} has successfully completed a proficiency check in accordance with 14 CFR §§ 61.409 and 61.419. I have determined that they are proficient and authorized for the additional {{catclass}} flight instructor privilege.',
    { note: 'Not applicable to the airplane or helicopter privilege. Must successfully accomplish a practical test per 14 CFR § 61.419(e).' }],
  ['A.55', 'Sport Pilot CFI', 'Flight instructor with a sport pilot rating — practical test (taking)', '14 CFR §§ 61.409 and 61.411',
    'I certify that {{student}} has received the required training of 14 CFR § 61.409 and met the aeronautical experience requirements of 14 CFR § 61.411. I have determined that they are prepared for the flight instructor with a sport pilot rating practical test in a {{catclass}}.',
    { note: 'Required in addition to the 14 CFR § 61.39 endorsements (A.1 and A.2).' }],
  ['A.56', 'Sport Pilot CFI', 'Flight instructor with a sport pilot rating — practical test completion', '14 CFR §§ 61.409 and 61.411',
    'I certify that {{student}} has met the requirements in accordance with 14 CFR §§ 61.409 and 61.411 and successfully completed the practical test. I have determined that they are proficient and authorized for the {{catclass}} flight instructor privilege.',
    { issuer: 'evaluator', note: 'Required by 14 CFR § 61.417 and issued by an authorized evaluator.' }],
  ['A.57', 'Sport Pilot CFI', 'Train sport pilots on flight by reference to instruments', '14 CFR § 61.412',
    'I certify that I have given {{student}} 3 hours of flight training and 1 hour of ground instruction specific to providing flight training on control and maneuvering an airplane solely by reference to the instruments in accordance with 14 CFR § 61.412. I have determined that they are proficient and authorized to provide training on control and maneuvering an airplane solely by reference to the flight instruments to this instructor’s sport pilot candidate, who intends to operate an aircraft with a VH greater than 87 KCAS on a cross-country flight.',
    { issuer: 'subpart_h', note: 'Given by an instructor certificated under 14 CFR part 61 subpart H to a flight instructor with a sport pilot rating (subpart K).' }],
  ['A.58', 'Sport Pilot CFI', 'Spin training (sport pilot CFI)', '14 CFR § 61.405(b)(1)(ii)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.405(b)(1)(ii). I have determined that they are competent and possess instructional proficiency in stall awareness, spin entry, spins, and spin recovery procedures.',
    { note: 'Only required for flight instructor airplane and flight instructor glider applicants.' }],

  ['A.59', 'Ground Instructor', 'Ground instructor who does not meet recent experience requirements', '14 CFR § 61.217(d)',
    'I certify that {{student}} has demonstrated knowledge in the subject areas prescribed for a {{groundtype}} ground instructor under 14 CFR § 61.213(a)(3) and (a)(4), as appropriate.',
    { note: 'Issued by an authorized instructor (ground or flight) as defined in 14 CFR § 61.1(b).' }],

  ['A.60', 'Helicopter — SFAR 73', 'R-22/R-44 ground training', 'SFAR 73, section 2(a)(1) or (2)',
    'I certify that {{student}}, Pilot Certificate No. {{certnum}} has received the ground training required by SFAR 73, section 2(a)(3)(i)–(v).'],
  ['A.61', 'Helicopter — SFAR 73', 'R-22 solo endorsement', 'SFAR 73, section 2(b)(3)',
    'I certify that {{student}}, Pilot Certificate No. {{certnum}} meets the experience requirements of SFAR 73, section 2(b)(3) and has been given training specified by SFAR 73, section 2(b)(3)(i)–(iv). They have been found proficient to solo the R-22 helicopter.'],
  ['A.62', 'Helicopter — SFAR 73', 'R-22 PIC endorsement', 'SFAR 73, section 2(b)(1)(ii)',
    'I certify that {{student}}, Pilot Certificate No. {{certnum}} has been given training specified by SFAR 73, section 2(b)(1)(ii)(A)–(D) for Robinson R-22 helicopters and is proficient to act as pilot in command. An annual flight review must be completed by {{reviewdate}} unless the requirements of SFAR 73, section 2(b)(1)(i) are met.',
    { note: 'The review date is 12 calendar months after the date of this endorsement.' }],
  ['A.63', 'Helicopter — SFAR 73', 'R-22 flight instructor endorsement', 'SFAR 73, section 2(b)(5)(iv)',
    'I certify that {{student}}, holder of CFI Certificate No. {{certnum}}, meets the experience requirements and has completed the flight training specified by SFAR 73, section 2(b)(5)(i)–(ii) and (iii)(A)–(D), and has demonstrated an ability to provide instruction on the general subject areas of SFAR 73, section 2(a)(3) and the flight training identified in SFAR 73, section 2(b)(5)(iii) in a Robinson R-22 helicopter.',
    { issuer: 'asi_dpe', note: 'May only be issued by an FAA aviation safety inspector (ASI) or authorized designated examiner per SFAR 73, section 2(b)(5)(iv).' }],
  ['A.64', 'Helicopter — SFAR 73', 'Flight review in an R-22 helicopter', 'SFAR 73, section 2(c)(1) and (3)',
    'I certify that {{student}}, Pilot Certificate No. {{certnum}} has satisfactorily completed the flight review in an R-22 required by 14 CFR § 61.56 and SFAR 73, section 2(c)(1) and (3), on {{flightdate}}.'],
  ['A.65', 'Helicopter — SFAR 73', 'R-44 solo endorsement', 'SFAR 73, section 2(b)(4)',
    'I certify that {{student}}, Pilot Certificate No. {{certnum}} meets the experience requirements of SFAR 73, section 2(b)(4) and has been given training specified by SFAR 73, section 2(b)(4)(i)–(iv). They have been found proficient to solo the R-44 helicopter.'],
  ['A.66', 'Helicopter — SFAR 73', 'R-44 PIC endorsement', 'SFAR 73, section 2(b)(2)(ii)',
    'I certify that {{student}}, Pilot Certificate No. {{certnum}} has been given training specified by SFAR 73, section 2(b)(2)(ii)(A)–(D) for Robinson R-44 helicopters and is proficient to act as pilot in command. An annual flight review must be completed by {{reviewdate}} unless the requirements of SFAR 73, section 2(b)(2)(i) are met.',
    { note: 'The review date is 12 calendar months after the date of this endorsement.' }],
  ['A.67', 'Helicopter — SFAR 73', 'R-44 flight instructor endorsement', 'SFAR 73, section 2(b)(5)(iv)',
    'I certify that {{student}}, holder of CFI Certificate No. {{certnum}}, meets the experience requirements and has completed the flight training specified by SFAR 73, section 2(b)(5)(i)–(ii) and (iii)(A)–(D), and has demonstrated an ability to provide instruction on the general subject areas of SFAR 73, section 2(a)(3) and the flight training identified in SFAR 73, section 2(b)(5)(iii) in a Robinson R-44 helicopter.',
    { issuer: 'asi_dpe', note: 'May only be issued by an FAA ASI or authorized Designated Pilot Examiner (DPE) per SFAR 73, section 2(b)(5)(iv).' }],
  ['A.68', 'Helicopter — SFAR 73', 'Flight review in an R-44 helicopter', 'SFAR 73, section 2(c)(2) and (3)',
    'I certify that {{student}}, Pilot Certificate No. {{certnum}} has satisfactorily completed the flight review in an R-44 required by 14 CFR § 61.56 and SFAR 73, section 2(c)(2) and (3), on {{flightdate}}.'],

  ['A.69', 'Recurrency & Reviews', 'Completion of a flight review', '14 CFR § 61.56(a) and (c)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has satisfactorily completed a flight review of 14 CFR § 61.56(a) on {{flightdate}}.',
    { note: 'No logbook entry reflecting unsatisfactory performance on a flight review is required.' }],
  ['A.70', 'Recurrency & Reviews', 'Completion of a phase of the FAA Pilot Proficiency Program (WINGS)', '14 CFR § 61.56(e)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has satisfactorily completed Level: {{level}}, PHASE NO. {{phase}} OF A WINGS PROGRAM ON {{flightdate}}.'],
  ['A.71', 'Recurrency & Reviews', 'Completion of an instrument proficiency check (IPC)', '14 CFR § 61.57(d)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has satisfactorily completed the instrument proficiency check of 14 CFR § 61.57(d) in a {{aircraft}} aircraft on {{flightdate}}.',
    { note: 'No logbook entry reflecting unsatisfactory performance on an IPC is required.' }],

  ['A.72', 'Aircraft Qualification', 'PIC in a complex airplane', '14 CFR § 61.31(e)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training of 14 CFR § 61.31(e) in a {{aircraft}} complex airplane. I have determined that they are proficient in the operation and systems of a complex airplane.'],
  ['A.73', 'Aircraft Qualification', 'PIC in a high-performance airplane', '14 CFR § 61.31(f)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training of 14 CFR § 61.31(f) in a {{aircraft}} high-performance airplane. I have determined that they are proficient in the operation and systems of a high-performance airplane.'],
  ['A.74', 'Aircraft Qualification', 'PIC in a pressurized aircraft capable of high-altitude operations', '14 CFR § 61.31(g)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training of 14 CFR § 61.31(g) in a {{aircraft}} pressurized aircraft. I have determined that they are proficient in the operation and systems of a pressurized aircraft.'],
  ['A.75', 'Aircraft Qualification', 'PIC in a tailwheel airplane', '14 CFR § 61.31(i)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training of 14 CFR § 61.31(i) in a {{aircraft}} of tailwheel airplane. I have determined that they are proficient in the operation of a tailwheel airplane.',
    { note: 'May be given in a sport pilot aircraft by a sport pilot instructor, or in an airplane by a flight instructor with a rating other than sport pilot.' }],
  ['A.76', 'Aircraft Qualification', 'Solo PIC without the appropriate category/class rating', '14 CFR § 61.31(d)(2)',
    'I certify that {{student}} has received the training as required by 14 CFR § 61.31(d)(2) to serve as a pilot in command in a {{catclass}} of aircraft. I have determined that they are prepared to solo that {{aircraft}} aircraft. Limitations: {{limitations}}.'],
  ['A.77', 'Recurrency & Reviews', 'Retesting after failure of a knowledge or practical test', '14 CFR § 61.49',
    'I certify that {{student}} has received the additional {{trainingtype}} training as required by 14 CFR § 61.49. I have determined that they are proficient to pass the {{testname}} knowledge/practical test.',
    { note: 'For a failed knowledge test, the instructor may complete the endorsement at the bottom of the Airman Knowledge Test Report (AKTR). For each practical test retake, sign the instructor recommendation block on the back of FAA Form 8710-1.' }],
  ['A.78', 'Aircraft Qualification', 'Additional aircraft category or class rating (other than ATP)', '14 CFR § 61.63(b) or (c)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training for an additional {{addrating}}. I have determined that they are prepared for the {{testname}} practical test for the addition of a {{typerating}} type rating.'],
  ['A.79', 'Aircraft Qualification', 'Type rating only, already holds the category/class rating (other than ATP)', '14 CFR § 61.63(d)(2)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.63(d)(2) for an addition of a {{typerating}} type rating.'],
  ['A.80', 'Aircraft Qualification', 'Type rating concurrently with an additional category/class rating (other than ATP)', '14 CFR § 61.63(d)(2)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.63(d)(2) for an addition of a {{typerating}} type rating. I have determined that they are prepared for the {{testname}} practical test for the addition of a {{typerating}} type rating.'],
  ['A.81', 'Aircraft Qualification', 'Type rating only, already holds the category/class rating (ATP level)', '14 CFR § 61.157(b)(2)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.157(b)(2) for an addition of a {{typerating}} type rating.'],
  ['A.82', 'Aircraft Qualification', 'Type rating concurrently with an additional category/class rating (ATP level)', '14 CFR § 61.157(b)(2)',
    'I certify that {{student}} has received the required training of 14 CFR § 61.157(b)(2) for an addition of a {{typerating}} type rating.'],

  ['A.83', 'Glider & Tow', 'Launch procedures for operating a glider', '14 CFR § 61.31(j)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training in a glider {{aircraft}} for {{launch}} procedure. I have determined that they are proficient in {{launch}} procedure.'],
  ['A.84', 'Glider & Tow', 'Glider and unpowered ultralight vehicle towing experience', '14 CFR § 61.69(a)(5)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has accomplished at least three flights in an aircraft while towing {{towitem}}.',
    { issuer: 'tow_pilot', note: 'Made by the pilot who is qualified per 14 CFR § 61.69(c) and (d) and who conducted the flights. This endorsement does not have to be made by a flight instructor.' }],
  ['A.85', 'Glider & Tow', 'Glider and unpowered ultralight vehicle towing ground and flight', '14 CFR § 61.69(a)(3)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required ground and flight training in {{towvehicle}}. I have determined that they are proficient in the techniques and procedures essential to the safe towing of {{towvehicles}}, including airspeed limitations, emergency procedures, signals used, and maximum angles of bank.'],

  ['A.86', 'Other', 'Review of a home-study curriculum', '14 CFR § 61.35(a)(1)',
    'I certify I have reviewed the home-study curriculum of {{student}}. I have determined that they are prepared for the {{testname}} knowledge test.',
    { note: 'This endorsement cannot be used for the ATP Airplane Multiengine Knowledge Test.' }],
  ['A.87', 'Other', 'Aeronautical experience credit — ultralight vehicles', '14 CFR § 61.52',
    'I certify that I have reviewed the records of {{student}}, as required by 14 CFR § 61.52(c). I have determined that they may use {{hours}} aeronautical experience obtained in an ultralight vehicle to meet the requirements for {{privilege}}.'],

  ['A.88', 'Special Training', 'NVGO ground training', '14 CFR § 61.31(k)(1)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the ground training required by 14 CFR § 61.31(k)(1), (i) through (v) to conduct night vision goggle operations.',
    { note: 'This training and endorsement must be given by an authorized instructor who meets 14 CFR § 61.195(k)(1)–(7). See 14 CFR § 61.31(k)(3) for exceptions.' }],
  ['A.89', 'Special Training', 'NVGO flight training and statement of proficiency', '14 CFR § 61.31(k)(2)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the flight training on night vision goggle operations required by 14 CFR § 61.31(k)(2), (i) through (iv). I find them proficient in the use of night vision goggles.',
    { note: 'This training and endorsement must be given by an authorized instructor who meets 14 CFR § 61.195(k)(1)–(7). See 14 CFR § 61.31(k)(3) for exceptions.' }],
  ['A.90', 'Special Training', 'Authorized to provide NVGO training', '14 CFR § 61.195(k)(7)',
    'I certify that {{student}}, holder of CFI Certificate No. {{certnum}}, meets the night vision goggle instructor requirements of 14 CFR § 61.195(k) and is authorized to perform the night vision goggle pilot-in-command qualification and recent flight experience requirements under 14 CFR §§ 61.31(k) and 61.57(f) and (g). This endorsement does not provide the authority to endorse another flight instructor as a night vision goggle instructor.',
    { issuer: 'faa_position', note: 'The signer’s “Position” is a person authorized by the FAA to provide this logbook endorsement (see FAA Order 8900.1).' }],
  ['A.91', 'Special Training', 'EFVS ground training', '14 CFR § 61.66(a)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has satisfactorily completed the ground training required by 14 CFR § 61.66(a) appropriate to the {{aircategory}} category of aircraft.'],
  ['A.92', 'Special Training', 'EFVS flight training', '14 CFR § 61.66(b)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the flight training required by 14 CFR § 61.66(b) and is proficient in the use of EFVS in the {{aircategory}} category of aircraft for EFVS operations conducted under {{efvsrule}}.'],
  ['A.93', 'Special Training', 'EFVS ground and flight training', '14 CFR § 61.66(a) and (b)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has satisfactorily completed the ground training required by 14 CFR § 61.66(a) and has received the flight training required by 14 CFR § 61.66(b) for EFVS operations and is proficient in the use of EFVS in the {{aircategory}} category of aircraft for EFVS operations conducted under {{efvsrule}}.'],
  ['A.94', 'Special Training', 'EFVS supplementary training', '14 CFR § 61.66(c)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has satisfactorily completed the required ground and flight training required by 14 CFR § 61.66(c) for EFVS operations and is proficient in the use of EFVS in the {{aircategory}} category of aircraft for EFVS operations conducted under {{efvsrule}}.'],

  ['A.95', 'Aircraft Qualification', 'PIC in an aircraft with a simplified flight controls designation', '14 CFR §§ 61.31(l) and 61.45(h)(1)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training of 14 CFR § 61.31(l)(1) in a {{aircraft}} aircraft with simplified flight controls designation. I have determined that {{student}} is proficient in the operation of an {{catclassmm}} aircraft with simplified flight controls.',
    { note: 'New in MOSAIC (2025).' }],
  ['A.96', 'Other', 'Initial cadre training in an aircraft with simplified flight controls', '14 CFR § 61.195(n)',
    'I certify that {{student}}, {{grade}}, {{certnum}}, has received the required training of 14 CFR § 61.195(n)(2)(ii) in a {{aircraft}} aircraft with simplified flight controls designation. I have determined that {{student}} is proficient in the operation of an {{catclassmm}} aircraft with simplified flight controls.',
    { note: 'New in MOSAIC (2025).' }],
];

const tokensOf = (text: string): string[] => {
  const out: string[] = [];
  (text.match(/\{\{(\w+)\}\}/g) || []).forEach((m) => {
    const k = m.slice(2, -2);
    if (!out.includes(k)) out.push(k);
  });
  return out;
};

export type EndorsementTemplate = {
  code: string;
  category: string;
  title: string;
  far: string;
  status: string;
  text: string;
  fields: string[];
  issuer: string;
  note: string;
  custom?: boolean;
};

export const ENDORSEMENT_TEMPLATES: EndorsementTemplate[] = rows.map(([code, category, title, far, text, extras = {}]) => ({
  code,
  category,
  title,
  far,
  status: 'verified', // wording copied from AC 61-65K (11/14/25) Appendix A
  text,
  fields: tokensOf(text), // may or may not include 'student'; the wizard always asks for the pilot first
  issuer: extras.issuer || 'instructor',
  note: extras.note || '',
}));

export const ENDORSEMENT_CATEGORIES = [...new Set(ENDORSEMENT_TEMPLATES.map((t) => t.category))];

export const FIELD_LABELS: Record<string, string> = {
  student: 'Pilot name (first, MI, last)',
  grade: 'Grade of pilot certificate',
  certnum: 'Certificate number',
  aircraft: 'Aircraft make & model',
  airport: 'Airport name',
  airports: 'Names of both airports',
  route: 'Route of flight',
  origin: 'Origination airport',
  landings: 'Names of the airports landed at',
  flightdate: 'Date',
  reviewdate: 'Date 12 calendar months after this endorsement',
  testname: 'Name of test / check',
  testtype: 'Type of practical test',
  certificate: 'Certificate being applied for',
  category: 'Aircraft category',
  catclass: 'Aircraft category and class',
  catclassmodel: 'Category / class / model',
  catclassmm: 'Category and class, make & model',
  model: 'Aircraft model',
  airspace: 'Name of airspace (Class B, C, or D)',
  document: 'Document presented (type and control/sequential number, if any)',
  conditions: 'Conditions or limitations (optional)',
  conditionsNone: 'Conditions or limitations (optional)',
  conditionsList: 'Conditions requiring endorsement (optional)',
  limitations: 'Limitations (optional)',
  institution: 'Institution name',
  subsection: 'Subsection of § 61.160',
  ratingcat: 'Airplane, helicopter, or powered-lift',
  subpara: 'Paragraph of § 61.185(a)',
  spinaircraft: 'An airplane or a glider',
  groundtype: 'Basic, advanced, or instrument',
  level: 'WINGS level',
  phase: 'Phase number',
  trainingtype: 'Flight and/or ground',
  addrating: 'Aircraft category/class rating',
  typerating: 'Specific category/class/type rating',
  launch: 'Launch procedure',
  towitem: 'What was towed',
  towvehicle: 'Glider or unpowered ultralight vehicle',
  towvehicles: 'Gliders or unpowered vehicles',
  hours: 'Number of hours',
  privilege: 'Certificate / rating / privilege',
  aircategory: 'Aircraft category',
  efvsrule: 'EFVS operations under',
};

export const FIELD_PLACEHOLDERS: Record<string, string> = {
  grade: 'e.g. Private Pilot',
  certnum: 'e.g. 1234567',
  aircraft: 'e.g. Cessna 172S',
  airport: 'e.g. KORL',
  airports: 'e.g. KORL and KMCO',
  route: 'e.g. KORL – KMCO – KORL',
  origin: 'e.g. KORL',
  landings: 'e.g. KMCO, KLAL',
  testname: 'e.g. Private Pilot',
  testtype: 'e.g. Sport Pilot',
  certificate: 'e.g. Private Pilot',
  category: 'e.g. airplane',
  catclass: 'e.g. airplane single-engine land',
  catclassmodel: 'e.g. airplane single-engine land / [model]',
  catclassmm: 'e.g. airplane single-engine land, [make & model]',
  model: 'e.g. [model]',
  airspace: 'e.g. Orlando Class C',
  document: 'e.g. U.S. passport no. 123456789',
  subsection: 'e.g. (b)',
  subpara: 'e.g. (2) or (3)',
  addrating: 'e.g. airplane multiengine land rating',
  typerating: 'e.g. CE-525',
  hours: 'e.g. 10.0',
  privilege: 'e.g. Private Pilot certificate',
  phase: 'e.g. 1',
  trainingtype: 'e.g. flight and ground',
  conditions: 'Leave blank if none',
  conditionsNone: 'Leave blank if none',
  conditionsList: 'Leave blank if none',
  limitations: 'Leave blank if none',
};

// Fields that are a fixed choice instead of free text.
export const FIELD_OPTIONS: Record<string, string[]> = {
  ratingcat: ['airplane', 'helicopter', 'powered-lift'],
  spinaircraft: ['an airplane', 'a glider'],
  groundtype: ['basic', 'advanced', 'instrument'],
  level: ['Basic', 'Advanced', 'Master'],
  launch: ['ground-tow', 'aerotow', 'self-launch'],
  towitem: ['a glider', 'an unpowered ultralight vehicle', 'a glider (simulating towing flight procedures)', 'an unpowered ultralight vehicle (simulating towing flight procedures)'],
  towvehicle: ['a glider', 'an unpowered ultralight vehicle'],
  towvehicles: ['gliders', 'unpowered vehicles'],
  efvsrule: ['14 CFR § 91.176(a)', '14 CFR § 91.176(b)', 'both 14 CFR § 91.176(a) and (b)'],
};

export const OPTIONAL_FIELDS = new Set(['conditions', 'conditionsNone', 'conditionsList', 'limitations']);
// When an optional field is left blank, these are printed instead (the AC text has a label before the blank).
const BLANK_FILL: Record<string, string> = { conditionsNone: 'None.', conditionsList: 'None.', limitations: 'None' };

export const DATE_FIELDS = new Set(['flightdate', 'reviewdate']);
export const DEFAULT_TODAY_FIELDS = ['flightdate'];

export const ISSUER_NOTES: Record<string, string> = {
  examiner: 'The AC says this endorsement is issued by an examiner, not a regular flight instructor.',
  evaluator: 'The AC says this endorsement is issued by an authorized evaluator, not a regular flight instructor.',
  institution: 'The AC says this is given by an institution or training provider, not an individual flight instructor.',
  asi_dpe: 'The AC says this can only be issued by an FAA aviation safety inspector or authorized designated examiner.',
  faa_position: 'The AC says this is signed by a person the FAA has authorized to provide it.',
  subpart_h: 'The AC says this is given by an instructor certificated under 14 CFR part 61 subpart H.',
  tow_pilot: 'The AC says this is made by the qualified tow pilot who conducted the flights; it does not have to be a flight instructor.',
}; 

const prettyDate = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
  if (!m) return v;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });
};

// Replace {{tokens}} with values. Blank required tokens print as a line; blank optional ones print nothing
// (or "None." where the AC text has a label in front of the blank).
export function fillStatement(text: string, values: Record<string, string>): string {
  return text
    .replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
      const raw = values[k] && String(values[k]).trim() ? String(values[k]).trim() : '';
      if (raw) return DATE_FIELDS.has(k) ? prettyDate(raw) : raw;
      if (OPTIONAL_FIELDS.has(k)) return BLANK_FILL[k] || '';
      return '________';
    })
    .replace(/ {2,}/g, ' ')
    .trim();
}
