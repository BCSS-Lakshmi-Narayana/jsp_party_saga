# Booth Coordinator App — API reference

**Base URL:** `https://karnataka.blurasaga.com/api/booth-app`
**Postman:** import `BoothCoordinatorApp.postman_collection.json` (42 requests in three folders: App, Read All Data, Saga Admin. Every request has saved example responses, and the login requests save tokens automatically).

The app reads the voter roll Saga already holds (uploaded ECI Final Roll 2026) and writes back what coordinators collect in the field. Saga admins create coordinators and surveys, and see the collected data per booth.

Every response is JSON: `{ "success": true, ... }` on success, `{ "success": false, "message": "..." }` on error.

---

## 1. Authentication

| Who | How | Can do |
|---|---|---|
| Coordinator / volunteer (the app) | `POST /auth/login` with mobile + password → `token` (valid 30 days) | The field-app routes, for their own seat and booths |
| **Supervisor** (read-only) | Same `POST /auth/login`. The account is created with `role: "supervisor"` | **Read everything:** every constituency, booth and voter (`/data/*`) and every `GET /admin/*`. Cannot change anything |
| Saga superadmin | Saga web login `POST https://karnataka.blurasaga.com/api/auth/login` → `access_token` | `/data/*` and `/admin/*`, both reads and writes (creates coordinators, supervisors and surveys) |

All three send `Authorization: Bearer <token>`.

- A Saga web token is rejected on app routes. A coordinator token is rejected on `/data/*` and `/admin/*`. A supervisor token is rejected on the field-app routes and on admin writes.
- A coordinator sees **only their seat**, and only the booths in their `parts` (an empty `parts` list = the whole seat).
- 5 wrong passwords lock that mobile number for 10 minutes (`429`).
- A deactivated coordinator's token stops working immediately (`401`).

```http
POST /auth/login
{ "mobile": "9876543210", "password": "secret123" }
```
```json
{ "success": true, "token": "eyJ…", "expires_in_days": 30,
  "coordinator": { "id": "d921…", "name": "Ravi Kumar", "mobile": "9876543210", "role": "coordinator",
                   "constituency": "KANAKAPURA", "constituency_key": "kanakapura", "parts": [1, 2],
                   "is_active": true, "last_login_at": null } }
```

## 2. Conventions

- **voter_ref** identifies a voter in every call. It's returned in every voter object. Don't use `voter_id` (EPIC) as a key: it isn't unique in real ECI rolls, and many rows have none.
- **Voting intention:** `support` | `opposed` | `undecided` | `not_available`, or `null` to clear it. Voters with no intention are counted as **pending**.
- **Phone:** a 10-digit Indian mobile number. `+91` and spaces are accepted and stripped.
- **Dates:** ISO 8601. Day boundaries are IST.
- **Offline sync:**
  - Queue status changes on the phone and send them with `POST /voters/status/bulk` (up to 500 per call).
  - For additions, survey responses and activity, send a `client_ref` (a UUID made on the phone). A retry with the same `client_ref` returns the original record with `"duplicate": true` instead of creating a second one.
- **Paging:** `page` (from 1) and `limit` (default 50, max 200). Responses include `total`, `page`, `limit` and `pages`.

## 3. Screens → endpoints

| App screen | Endpoint |
|---|---|
| Login | `POST /auth/login` |
| Home / dashboard | `GET /booths` (booth picker) + `GET /booths/{part}/dashboard` |
| Voter list (All / Our Support / Not Voting / Undecided tabs) | `GET /booths/{part}/voters?status=…` (the `tabs` field gives the tab counts) |
| Voter details | `GET /voters/{voter_ref}` |
| Update voting intention | `PUT /voters/{voter_ref}/status` |
| Add / update voter | `POST /booths/{part}/voters` (new person) or `PUT …/status` (existing) |
| Households | `GET /booths/{part}/households` |
| Team & volunteers (attendance) | `POST /activity` (`check_in` / `check_out`) + `GET /activity` |
| Reports | `GET /booths/{part}/report` |
| Surveys | `GET /surveys` + `POST /surveys/{id}/responses` |
| Local issues (talking points) | `GET /seat/issues` |

## 4. App endpoints (coordinator token)

### `GET /me`
Returns the profile plus the seat roll: `{ constituency, constituency_key, roll_year, booths_total, voters_total }`.

### `POST /auth/change-password`
`{ "old_password": "…", "new_password": "≥6 chars" }`

### `GET /booths`
Returns the coordinator's booths:
```json
{ "constituency": "KANAKAPURA", "roll_year": 2026,
  "booths": [ { "part": 1, "polling_station": "Govt. Higher Primary School room no 1, …", "locality": "CHIKKENAHALLI",
                "total_voters": 910, "households": 267, "support": 0, "opposed": 0, "undecided": 0,
                "not_available": 0, "pending": 910, "visited": 0 } ] }
```

### `GET /booths/{part}/dashboard`
Returns:
- `total_voters`
- `electors` { male, female, third_gender, total }
- `intention` { support, opposed, undecided, not_available, pending }
- `visited`, `phones_collected`, `coverage_pct`, `households`, `field_additions`
- `demographics` { age_bands, avg_age, young_pct, senior_pct, gender_ratio, avg_per_household }

### `GET /booths/{part}/voters`
**Query parameters:**
- `status`: `all` | `support` | `opposed` | `undecided` | `not_available` | `pending` | `visited` | `not_visited`
- `q`: searches name, relation name, house number and voter ID
- `gender`: `male` | `female` | `third` | `other`
- `age_min`, `age_max`, `page`, `limit`

```json
{ "part": 1, "status": "all", "total": 910, "page": 1, "limit": 50, "pages": 19,
  "tabs": { "all": 910, "support": 1, "opposed": 1, "undecided": 1, "not_available": 0, "pending": 907 },
  "voters": [ { "voter_ref": "6b0d…", "part": 1, "sl": 1, "voter_id": "ZVG4674982", "name": "Saraswathamma",
                "relation": "Narasimhaiah", "house_no": "0", "age": 61, "gender": "Female",
                "status": { "intention": "support", "phone": "9845000000", "visited": true,
                            "visited_at": "2026-12-02T12:41:07.662Z", "notes": "…", "extra": {},
                            "updated_at": "…", "updated_by": "Ravi Kumar" } } ] }
```
`status` is `null` for a voter nobody has updated yet.

### `GET /voters/{voter_ref}`
Returns:
- `voter`: same shape as in the list
- `history`: the last 10 changes, each `{ intention, phone, visited, notes, at, by }`
- `household`: `{ reliable, house_no, members: [voter…] }`

`reliable: false` means the roll has no usable house number (blank or "0"), so there's no household list. The app should let the coordinator group people by hand.

### `PUT /voters/{voter_ref}/status`
Send any subset of these fields:
```json
{ "intention": "support", "phone": "9845000000", "visited": true, "visited_at": "2026-12-02T10:30:00+05:30",
  "notes": "Met at home", "extra": { "community": "…", "scheme_beneficiary": true } }
```
- `visited: true` without `visited_at` stamps the current time.
- `extra` is a free object for campaign fields that aren't in the schema yet.
- The response is the updated voter.

### `POST /voters/status/bulk`
```json
{ "updates": [ { "voter_ref": "…", "intention": "undecided", "visited": true }, { "voter_ref": "…", "intention": "opposed" } ] }
```
The response is `{ saved, failed, results: [ { voter_ref, ok, error? } ] }`. Each update stands alone: one bad row doesn't block the others.

### `GET /booths/{part}/households`
Returns voters grouped by house number: `{ households_total, voters_without_house_no, households: [ { house_no, members, names, support, opposed, undecided, not_available, visited, voter_refs } ] }`.

### `POST /booths/{part}/voters` (a person missing from the roll)
```json
{ "client_ref": "uuid", "name": "New Voter", "relation": "Father name", "house_no": "12", "age": 19,
  "gender": "Female", "voter_id": "", "phone": "9845011111", "intention": "support", "notes": "Form 6 pending" }
```
- Saved as a field addition with `review_status: pending`. It's never written into the ECI roll.
- `gender`: `Male` | `Female` | `Third` | `Other`. `age`: 18–120.

`GET /booths/{part}/additions` lists them.

### `GET /surveys`
Returns the active surveys for this coordinator's seat and booths:
```json
{ "surveys": [ { "id": "9c09…", "title": "Door-to-door issues survey", "target": "voter",
  "questions": [ { "id": "q1", "type": "single_choice", "label": "Main local issue", "label_kn": "ಮುಖ್ಯ ಸ್ಥಳೀಯ ಸಮಸ್ಯೆ",
                   "options": ["Roads", "Water", "Jobs"], "required": true },
                 { "id": "q2", "type": "yes_no", "label": "Receives Gruha Lakshmi?", "options": [], "required": false } ] } ] }
```
Question types and the answer each expects:

| Type | Answer |
|---|---|
| `text` | string |
| `number` | number |
| `single_choice` | one of `options` |
| `multi_choice` | array of `options` |
| `yes_no` | true / false |
| `rating` | 1–5 |
| `date` | ISO date |

### `POST /surveys/{survey_id}/responses`
```json
{ "client_ref": "uuid", "voter_ref": "…", "part": 1, "answers": { "q1": "Water", "q2": true, "q3": 4 },
  "location": { "lat": 12.54, "lng": 77.42 }, "submitted_at": "2026-12-02T10:31:00+05:30" }
```
- A `target: voter` survey needs `voter_ref`. A `target: booth` survey needs `part`.
- Answers are validated against the questions: a required answer that's missing, an option that isn't in the list, or an unknown question ID all return `400`.

### `POST /activity` (attendance and field work)
```json
{ "client_ref": "uuid", "type": "check_in", "part": 1, "location": { "lat": 12.54, "lng": 77.42 }, "at": "2026-12-02T09:00:00+05:30" }
```
- `type`: `check_in` | `check_out` | `door_to_door` | `meeting` | `rally` | `call` | `note` | `other`.
- Optional: `count` (houses or people covered) and `note`.

`GET /activity` returns the coordinator's own log, filtered by `part`, `type`, `from` and `to`.

### `GET /booths/{part}/report`
Returns:
- `vote_status` { support, opposed, undecided, not_available, pending }, each `{ count, pct }`
- `visited`, `phones_collected`
- `household_summary` { households, touched, with_support, voters_without_house_no }
- `team_attendance_30d` { check_in_days, last_check_in }
- `activity_30d` (count per type)
- `field_additions`, `survey_responses`

### `GET /seat/issues?days=30`
Returns what people in the seat are posting about, from Saga's social-media monitoring:
- `tone` { supportive, opposing, neutral }
- `issues` (top topics, each with supportive and opposing counts)
- `recent_complaints` (text, topic, date, url)

## 5. Read all data (supervisor token or Saga superadmin token, `/data/*`)

These calls read every constituency, booth and voter Saga holds. Each voter comes with whatever coordinators have collected (intention, phone, visited, notes), or `status: null`.

| Method & path | Returns |
|---|---|
| `GET /data/constituencies?with_voter_data=true` | All 224 Karnataka constituencies: AC number, district, Lok Sabha seat, MLA, party, `has_voter_data`, and `voter_roll { roll_name, roll_year, booths, voters, uploaded_at }`. Leave out the filter to get all 224 |
| `GET /data/constituencies/{constituency}` | The seat's full profile (MLA, election results and so on) plus the voter roll summary |
| `GET /data/constituencies/{constituency}/booths` | Every booth: polling station, locality, total voters, electors by gender, demographics (households, age bands, gender ratio), and canvass counts (support, opposed, undecided, not_available, pending, visited) |
| `GET /data/constituencies/{constituency}/booths/{part}/voters?page=&limit=` | One booth's voters with their status. `limit` goes up to 1000, and a booth is usually under 1,500 voters. Filters: `status`, `q`, `gender`, `age_min`, `age_max` |
| `GET /data/constituencies/{constituency}/voters?page=&limit=` | Every voter of the seat across all booths, ordered by booth then serial number, up to 1000 per page. Same filters |
| `GET /data/constituencies/{constituency}/export?format=csv\|json[&part=]` | **The whole roll as a download**, streamed |
| `GET /data/voters/{voter_ref}` | One voter from any seat: booth, full status history and household |

`{constituency}` is the seat name, for example `Kanakapura`. Use `voter_roll.roll_name` from the constituencies list, because a few rolls are spelled the ECI way (SORABA, YEMKANMARDI).

**Export details:**
- A seat is about 200,000 rows: around 75 MB as JSON, smaller as CSV.
- The CSV has a UTF-8 BOM, so Excel shows Kannada text correctly.
- Columns: `voter_ref, constituency, part, polling_station, sl, voter_id, name, relation, house_no, age, gender, intention, phone, visited, visited_at, notes`.

**To copy everything:**
1. Call `GET /data/constituencies?with_voter_data=true`.
2. For each seat, either run `export` once, or page through `/voters` with `limit=1000`.
3. To keep in sync afterwards, re-read `/booths` (the canvass counts) and the voters whose status changed.

**Data held:** 10 constituencies, 2,656 booths and 2,030,472 voters (Final Roll 2026).

## 6. Saga admin endpoints (`/admin/*`)

Reads (`GET`) accept a supervisor token or a Saga superadmin token. Writes (`POST`, `PUT`, `DELETE`) need a Saga superadmin token.

| Method & path | Purpose |
|---|---|
| `GET /admin/seats` | Seats with a committed roll (booths, voters, active coordinators) |
| `POST /admin/coordinators` | `{ name, mobile, password, constituency, parts: [1,2,3], role: coordinator\|volunteer }`. Booths are checked against the roll. **Supervisor:** `{ name, mobile, password, role: "supervisor" }`, with no seat or booths |
| `GET /admin/coordinators?constituency=&active=` | List coordinators |
| `PUT /admin/coordinators/{id}` | Change `name`, `parts`, `constituency`, `role` or `is_active`, or reset `password` |
| `DELETE /admin/coordinators/{id}` | Deactivate (the token stops working) |
| `POST /admin/surveys` | `{ title, description, constituencies: [], parts: [], target: voter\|booth, questions: [...], starts_at, ends_at }` |
| `GET /admin/surveys` | All surveys, with response counts |
| `PUT /admin/surveys/{id}` | Edit, or close with `is_active: false`. Questions are locked once the first response arrives |
| `GET /admin/surveys/{id}/responses?constituency=&part=` | Survey answers |
| `GET /admin/progress?constituency=` | **The app's data in Saga:** for each booth, support, opposed, undecided, not_available, pending, coverage %, visited, phones, field additions, last update and coordinators, plus seat totals |
| `GET /admin/additions?constituency=&part=&review_status=` | People added in the field |
| `GET /admin/activity?constituency=&part=&coordinator_id=&type=&from=&to=` | Attendance and field activity |

## 7. Errors

| Code | When |
|---|---|
| 400 | A field fails validation; the `message` says which field and why |
| 401 | No token, an invalid or expired token, the wrong token type, or a deactivated account |
| 403 | The booth isn't assigned to this coordinator, the survey isn't open for this booth, or the token type isn't allowed here (supervisor on the app, coordinator on /data) |
| 404 | No roll for the seat, the booth isn't in the roll, the voter isn't in your seat, or the survey is closed |
| 409 | Duplicate: a coordinator's mobile is already registered, or a survey with responses can't change its questions |
| 429 | Too many login attempts |

## 8. Data available today

Committed rolls (Final Roll 2026), from `GET /data/constituencies?with_voter_data=true`:

| AC | Seat (roll name) | Booths | Voters |
|---|---|---|---|
| 2 | Chikkodi-Sadalga | 255 | 214,977 |
| 10 | Yemkanmardi | 243 | 193,340 |
| 29 | Babaleshwar | 259 | 204,006 |
| 40 | Chittapur | 263 | 200,776 |
| 116 | Soraba | 256 | 186,351 |
| 134 | Koratagere | 256 | 195,534 |
| 179 | Devanahalli | 296 | 198,006 |
| 184 | Kanakapura | 301 | 208,283 |
| 204* | Mangalore | 260 | 214,041 |
| 219 | Varuna | 267 | 215,158 |
| | **Total** | **2,656** | **2,030,472** |

\* Filed in Saga as "Mangalore" (AC 204). The roll file's own header reads Mangalore City South (AC 203).

**Per voter:** sl, voter ID, name, relation name, house number, age, gender.

**Phone numbers and voting intention exist only once coordinators collect them.**

Voter data is personal:
- The API limits each coordinator to their own booths, and the app shouldn't cache more than the coordinator's booths on the device.
- Supervisor accounts read everything, so give them only to people who need full access, and store exported files securely.
