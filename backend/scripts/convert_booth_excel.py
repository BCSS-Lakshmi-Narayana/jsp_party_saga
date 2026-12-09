"""
convert_booth_excel.py — turn the per-booth ECI roll Excel files
(Kanakapura_Booth_NNN_YYYY_<village>.xlsx, one per polling station) into the
files the Booth-Level Voter Data upload panel expects:

    <out>/<seat>.summary.json   one row per booth (part, locality, polling station, elector counts)
    <out>/<part>.json           one array of voters per booth (sl, voter_id, name, relation, house_no, age, gender)

Usage:
    python scripts/convert_booth_excel.py <excel_folder> <out_folder> [seat_name]

Read-only on the inputs. Prints a validation report (header totals vs voter rows).
"""
import glob
import json
import os
import re
import sys

import openpyxl

src, out = sys.argv[1], sys.argv[2]
seat_name = sys.argv[3] if len(sys.argv) > 3 else None
os.makedirs(out, exist_ok=True)

HEADER_ROW = 'Serial No'


def clean(v):
    if v is None:
        return ''
    return re.sub(r'\s+', ' ', str(v)).strip()


summary, problems, meta = [], [], {}
total_voters = 0
for path in sorted(glob.glob(os.path.join(src, '*.xlsx'))):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    rows = list(wb.worksheets[0].iter_rows(values_only=True))
    head, start = {}, None
    for i, r in enumerate(rows):
        if r and clean(r[0]) == HEADER_ROW:
            start = i + 1
            break
        if r and r[0] and len(r) > 2:
            head[clean(r[0])] = r[2]
    if start is None:
        problems.append(f'{os.path.basename(path)}: no "{HEADER_ROW}" table header')
        continue

    part = int(head.get('Part Number') or head.get('Polling Station Number') or 0)
    if part <= 0:
        problems.append(f'{os.path.basename(path)}: no part number')
        continue

    voters, g = [], {'Male': 0, 'Female': 0, 'Third': 0, 'Other': 0}
    for r in rows[start:]:
        if not r or r[0] is None or clean(r[0]) == '':
            continue
        try:
            sl = int(r[0])
        except (TypeError, ValueError):
            continue
        gender = clean(r[6]) if len(r) > 6 else ''
        try:
            age = int(r[5]) if r[5] not in (None, '') else None
        except (TypeError, ValueError):
            age = None
        voters.append({
            'sl': sl,
            'voter_id': clean(r[1]),
            'name': clean(r[2]),
            'relation': clean(r[3]),
            'house_no': clean(r[4]),
            'age': age,
            'gender': gender,
        })
        gl = gender.lower()
        g['Male' if gl.startswith('m') else 'Female' if gl.startswith('f') else 'Third' if gl.startswith('t') else 'Other'] += 1

    with open(os.path.join(out, f'{part}.json'), 'w', encoding='utf-8') as fh:
        json.dump(voters, fh, ensure_ascii=False)
    total_voters += len(voters)

    hm, hf, ht = int(head.get('Male Electors') or 0), int(head.get('Female Electors') or 0), int(head.get('Third Gender Electors') or 0)
    htot = int(head.get('Total Electors') or 0)
    if abs(htot - len(voters)) > max(5, htot * 0.02):
        problems.append(f'part {part}: header says {htot} electors, file has {len(voters)} voter rows')

    ps_name, ps_addr = clean(head.get('Polling Station Name')), clean(head.get('Polling Station Address'))
    summary.append({
        'part': part,
        'locality': clean(head.get('Main Town or Village')) or clean(head.get('Section')),
        'polling_station': ps_name + (f', {ps_addr}' if ps_addr and ps_addr.lower() not in ps_name.lower() else ''),
        'polling_station_number': head.get('Polling Station Number'),
        'section': clean(head.get('Section')),
        'police_station': clean(head.get('Police Station')),
        'taluka': clean(head.get('Taluka')),
        'pin_code': clean(head.get('Pin Code')),
        'electors_male': hm,
        'electors_female': hf,
        'electors_third_gender': ht,
        'electors_unclassified': 0,
        'electors_total': htot or (hm + hf + ht),
        'voters_in_file': len(voters),
    })
    if not meta:
        meta = {
            'ac_number': head.get('Assembly Constituency Number'),
            'ac_name': clean(head.get('Assembly Constituency Name')),
            'roll_year': head.get('Roll Year'),
            'roll': clean(head.get('Roll Identification')),
        }

summary.sort(key=lambda r: r['part'])
seat = seat_name or re.sub(r'\s*\(.*?\)\s*', '', meta.get('ac_name', 'seat')).strip()
with open(os.path.join(out, f'{seat.lower()}.summary.json'), 'w', encoding='utf-8') as fh:
    json.dump(summary, fh, ensure_ascii=False, indent=1)

parts = [r['part'] for r in summary]
missing = sorted(set(range(1, max(parts) + 1)) - set(parts)) if parts else []
print(json.dumps(meta, ensure_ascii=False))
print(f'booths: {len(summary)} (parts {min(parts)}-{max(parts)}), missing part numbers: {missing or "none"}')
print(f'voters written: {total_voters:,} | header electors total: {sum(r["electors_total"] for r in summary):,} '
      f'(male {sum(r["electors_male"] for r in summary):,}, female {sum(r["electors_female"] for r in summary):,}, '
      f'third {sum(r["electors_third_gender"] for r in summary):,})')
print(f'problems: {len(problems)}')
for p in problems[:30]:
    print('  !', p)
print(f'output: {out}  ->  {seat.lower()}.summary.json + {len(summary)} booth files')
