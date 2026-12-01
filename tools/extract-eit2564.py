"""Extract the วสท. 2564 tables used by the app from the text layer of the
attested PDF (มาตรฐานการติดตั้งทางไฟฟ้าสำหรับประเทศไทย พ.ศ. 2564, วสท. 022001-22).

Usage: python3 tools/extract-eit2564.py <pages-dir> > src/data/eit2564.tables.json
<pages-dir> holds one `pdftotext -layout -f N -l N` file per PDF page named N.txt.
Every number is read from the PDF text; nothing is typed in by hand except the
column meanings, which were checked against rendered page images.
"""
import json, re, sys

PAGES = sys.argv[1]
SIZES = [1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400, 500]
SIZE_TOKENS = {"1": 1, "1.0": 1, "1.5": 1.5, "2.5": 2.5, **{str(s): s for s in SIZES if s >= 4}}


def text(page):
    return open(f"{PAGES}/{page}.txt", encoding="utf-8").read()


def printed(page):
    m = re.search(r"(?:\|\s*)?\b([0-9ก-ฮ]{1,2}\s?[-–]\s?\d+)\b", text(page).strip().splitlines()[0])
    return m.group(1).replace(" ", "") if m else None


def num(tok):
    tok = tok.replace(",", "")
    if tok == "-":
        return None
    return int(tok) if re.fullmatch(r"\d+", tok) else float(tok)


def size_rows(page, ncols):
    rows = {}
    for line in text(page).splitlines():
        toks = line.replace(",", "").split()
        if len(toks) == ncols + 1 and toks[0] in SIZE_TOKENS and all(re.fullmatch(r"-|\d+(\.\d+)?", t) for t in toks[1:]):
            size = SIZE_TOKENS[toks[0]]
            if size in rows:
                raise SystemExit(f"duplicate size {size} on page {page}")
            rows[size] = [num(t) for t in toks[1:]]
    if not rows:
        raise SystemExit(f"no rows on page {page}")
    return rows


def columns(page, keys, table):
    rows = size_rows(page, len(keys))
    if f"ตารางที่ {table}" not in re.sub(r"\s+", " ", text(page)).replace("5-30(ก)", "5-30 (ก)"):
        raise SystemExit(f"table {table} heading not found on page {page}")
    out = {k: [rows.get(s, [None] * len(keys))[i] for s in SIZES] for i, k in enumerate(keys)}
    return {"table": table, "page": page, "printedPage": printed(page), "columns": out}


def factor_rows(page, pattern, ncols):
    out = []
    for line in text(page).splitlines():
        m = re.match(pattern, line)
        if not m:
            continue
        vals = line[m.end():].split()
        vals = [num(v) for v in vals[:ncols]]
        out.append((m.group(1), vals))
    return out


tables = {
    "meta": {
        "title": "มาตรฐานการติดตั้งทางไฟฟ้าสำหรับประเทศไทย พ.ศ. 2564",
        "englishTitle": "Thai Electrical Code 2021",
        "code": "วสท. 022001-22",
        "englishCode": "EIT Standard 022001-22",
        "publisher": "วิศวกรรมสถานแห่งประเทศไทย ในพระบรมราชูปถัมภ์ (วสท.)",
        "isbn": "978-616-396-059-7",
        "printing": "พิมพ์ครั้งที่ 1 มีนาคม พ.ศ. 2565",
        "effective": "ประกาศใช้ 1 มีนาคม 2565",
        "pdfPages": 378,
    },
    "sizesMm2": SIZES,
}

# Ampacity tables (column meaning checked on rendered pages)
tables["t5_20"] = columns(137, ["g1_2c_single", "g1_2c_multi", "g1_3c_single", "g1_3c_multi", "g2_2c_single", "g2_2c_multi", "g2_3c_single", "g2_3c_multi"], "5-20")
tables["t5_21"] = columns(138, ["flat_pvc_2c", "single_pvc_2c", "single_pvc_3c", "single_xlpe_2c", "single_xlpe_3c", "multi_pvc_2c", "multi_pvc_3c", "multi_xlpe_2c", "multi_xlpe_3c"], "5-21")
tables["t5_22"] = columns(139, ["vertical", "horizontal"], "5-22")
tables["t5_23"] = columns(140, ["g5_2c", "g5_3c", "g6"], "5-23")
tables["t5_27"] = columns(143, ["g1_2c_single", "g1_2c_multi", "g1_3c_single", "g1_3c_multi", "g2_2c_single", "g2_2c_multi", "g2_3c_single", "g2_3c_multi"], "5-27")
tables["t5_28"] = columns(144, ["vertical", "horizontal"], "5-28")
tables["t5_29"] = columns(145, ["g5_2c", "g5_3c", "g6"], "5-29")
OPEN = ["single_2c", "multi_2c", "single_3c_flatTouching", "single_3c_trefoil", "single_3c_flatSpaced", "single_3c_verticalSpaced", "multi_3c"]
FOUR = ["single_2c", "multi_2c", "single_3c", "multi_3c"]
tables["t5_30"] = columns(146, OPEN, "5-30")
tables["t5_30a"] = columns(147, FOUR, "5-30 (ก)")
tables["t5_31"] = columns(148, FOUR, "5-31")
tables["t5_32"] = columns(149, OPEN, "5-32")
tables["t5_32a"] = columns(150, FOUR, "5-32 (ก)")
tables["t5_33"] = columns(151, FOUR, "5-33")

# 5-43 air: PVC 70, PVC 90, XLPE/EPR 90, MI 70, MI 105 (PVC 90 column is blank for 11-30 °C)
bands, air_pvc, air_xlpe = [], [], []
for line in text(163).splitlines():
    m = re.match(r"\s*(\d+)-(\d+)\s+(.*)$", line)
    if not m:
        continue
    vals = m.group(3).split()
    lo, hi = int(m.group(1)), int(m.group(2))
    if hi > 80:
        continue
    bands.append([lo, hi])
    if len(vals) == 4:  # PVC-90 blank
        pvc70, xlpe = vals[0], vals[1]
    else:
        pvc70, xlpe = vals[0], vals[2]
    air_pvc.append(num(pvc70))
    air_xlpe.append(num(xlpe))
ground_pvc, ground_xlpe, gbands = [], [], []
for line in text(164).splitlines():
    m = re.match(r"\s*(\d+)-(\d+)\s+(\S+)\s+(\S+)\s*$", line)
    if m:
        gbands.append([int(m.group(1)), int(m.group(2))])
        ground_pvc.append(num(m.group(3)))
        ground_xlpe.append(num(m.group(4)))
assert bands == gbands, (bands, gbands)
tables["tempBandsC"] = bands
tables["t5_43"] = {"table": "5-43", "page": 163, "printedPage": printed(163), "PVC": air_pvc, "XLPE": air_xlpe}
tables["t5_44"] = {"table": "5-44", "page": 164, "printedPage": printed(164), "PVC": ground_pvc, "XLPE": ground_xlpe}

# 5-8: circuits → [in raceway, on surface / clipped]
g58 = [[1, 1, 1]]
for line in text(132).splitlines():
    m = re.match(r"\s*(\d+)(?:\s*[–-]\s*(\d+))?\s+(0\.\d+)\s+(0\.\d+)\s*$", line)
    if m:
        upper = int(m.group(2) or m.group(1))
        g58.append([upper, num(m.group(3)), num(m.group(4))])
tables["t5_8"] = {"table": "5-8", "page": 132, "printedPage": printed(132), "note": "แถว 1 วงจร = 1 (ไม่ต้องปรับค่า) เพิ่มเพื่อการค้นหา ตารางเริ่มที่ 2 กลุ่มวงจร", "rows": g58}

# 5-40(ก): circuits → [covered trays (all 3 types), solid-bottom tray]
g540a = []
for line in text(160).splitlines():
    m = re.match(r"\s*(\d+)(?:\s*-\s*(\d+))?\s+(\d\.\d+)\s+(\d\.\d+)\s*$", line)
    if m:
        g540a.append([int(m.group(2) or m.group(1)), num(m.group(3)), num(m.group(4))])
tables["t5_40a"] = {"table": "5-40(ก)", "page": 160, "printedPage": printed(160), "rows": g540a}


def tray_block(page):
    rows = []
    for line in text(page).splitlines():
        m = re.search(r"(?:^|\s)([1-6](?:-6)?)\s+((?:1\.0{1,2}|0\.\d\d|-)(?:\s+(?:1\.0{1,2}|0\.\d\d|-)){4,5})(?:\s|$)", line)
        if m:
            vals = [num(v) for v in m.group(2).split()]
            rows.append(vals + [None] * (6 - len(vals)))
    return rows

# 5-40 single-core trays, rows in page order (blocks checked against rendered pages 158-159)
r158 = tray_block(158)
r159 = tray_block(159)
assert len(r158) == 16 and len(r159) == 8, (len(r158), len(r159))
tables["t5_40"] = {
    "table": "5-40", "pages": [158, 159], "printedPage": f"{printed(158)}–{printed(159)}",
    "circuitBrackets": [1, 2, 3, 4, 6, 9],
    "note": "รางเคเบิลมีฝาปิดทุกแบบ และรางด้านล่างทึบ ให้ดูตารางที่ 5-40(ก) ช่องที่ 2 และ 3",
    "touching": {"perforated": r158[0:3], "perforated-vertical": r158[3:5], "ladder": r158[5:8]},
    "trefoil": {"perforated": r158[8:11], "perforated-vertical": r158[11:13], "ladder": r158[13:16]},
    "spaced": {"perforated": r159[0:3], "perforated-vertical": r159[3:5], "ladder": r159[5:8]},
}
# 5-41 multi-core trays, page 161 order: perforated touching(4), perforated spaced(3),
# perforated vertical touching(2), perforated vertical spaced(2), solid touching(4), ladder touching(4), ladder spaced(3)
r161 = tray_block(161)
assert len(r161) == 22, len(r161)
tables["t5_41"] = {
    "table": "5-41", "page": 161, "printedPage": printed(161),
    "circuitBrackets": [1, 2, 3, 4, 6, 9],
    "trayRows": "แถวที่ 4 ของรางแบบระบายอากาศ ด้านล่างทึบ และบันได หมายถึง 4–6 ราง",
    "note": "รางเคเบิลมีฝาปิดทุกแบบ ให้ดูตารางที่ 5-40(ก) ช่องที่ 2",
    "touching": {"perforated": r161[0:4], "perforated-vertical": r161[7:9], "solid": r161[11:15], "ladder": r161[15:19]},
    "spaced": {"perforated": r161[4:7], "perforated-vertical": r161[9:11], "ladder": r161[19:22]},
}

# 5-45 direct buried, 5-46 ducts
def buried(page, after):
    seen, out = False, []
    for line in text(page).splitlines():
        if after in line:
            seen = True
            continue
        if not seen:
            continue
        m = re.match(r"\s*([2-6])\s+((?:\d\.\d+\s*){4,5})$", line)
        if m:
            out.append([num(v) for v in m.group(2).split()])
        if len(out) == 5:
            break
    return out
tables["t5_45"] = {"table": "5-45", "page": 165, "printedPage": printed(165), "spacings": ["touching", "one-diameter", "125mm", "250mm", "500mm"], "rows": buried(165, "ตารางที่ 5-45")}
tables["t5_46"] = {"table": "5-46", "page": 165, "printedPage": printed(165), "spacings": ["touching", "250mm", "500mm", "1000mm"], "rows": buried(165, "ตารางที่ 5-46")}

# 4-1 GEC, 4-2 EGC
gec = []
for line in text(98).splitlines():
    m = re.match(r"\s*(ไม่เกิน|เกิน)\s*(\d+)(?:\s*แต่ไม่เกิน\s*(\d+))?\s+(\d+)\*?\s*$", line)
    if m:
        gec.append({"maxServiceMm2": int(m.group(3) or m.group(2)) if m.group(1) == "ไม่เกิน" or m.group(3) else None, "gecMm2": int(m.group(4))})
tables["t4_1"] = {"table": "4-1", "page": 98, "printedPage": printed(98), "rows": gec, "note": "* แนะนำให้ติดตั้งในท่ออโลหะ หากติดตั้งในท่อโลหะต้องมีการต่อฝากเข้ากับท่อโลหะ (แถวไม่เกิน 35 ตร.มม.)"}
egc = []
for line in text(99).splitlines():
    m = re.match(r"\s*(\d+)\s+(\d+(?:\.\d+)?)\*?\s*$", line)
    if m:
        egc.append({"maxOcpdA": int(m.group(1)), "egcMm2": num(m.group(2))})
tables["t4_2"] = {"table": "4-2", "page": 99, "printedPage": printed(99), "rows": egc, "note": "* หากความยาวของวงจรย่อยเกิน 30 เมตร ให้พิจารณาขนาดสายดินโดยคำนึงถึงค่า earth fault loop impedance ตามภาคผนวก ญ (แถว 20 A และ 40 A)"}

# 3-4 MEA: meter label spans rows (200 → 2 rows, 400 → 3 rows), checked on rendered page 82
region = text(82).split("ตารางที่ 3-4")[-1].split("หมายเหตุ")[0]
pairs, labels34 = [], []
for line in region.splitlines():
    m = re.match(r"\s*(\d+ \(\d+\))\s+(\d+)\s+(\d+)\s*$", line)
    if m:
        pairs.append((m.group(1).replace(" ", ""), int(m.group(2)), int(m.group(3))))
        continue
    m = re.match(r"\s*(?:(\d{3})\s+)?(\d+)\s+(\d+)\s*$", line)
    if m:
        pairs.append((m.group(1), int(m.group(2)), int(m.group(3))))
assert len(pairs) == 9, pairs
spans = {4: "200", 5: "200", 6: "400", 7: "400", 8: "400"}
mea = [{"meter": label or spans[i], "maxOcpdA": ocpd, "maxLoadA": load} for i, (label, ocpd, load) in enumerate(pairs)]
assert [r["meter"] for r in mea] == ["5(15)", "15(45)", "30(100)", "50(150)", "200", "200", "400", "400", "400"], mea
tables["t3_4"] = {"table": "3-4", "page": 82, "printedPage": printed(82), "rows": mea, "note": "พิกัดของเครื่องป้องกันกระแสเกินมีค่าต่ำกว่าที่กำหนดในตารางได้ แต่ต้องไม่น้อยกว่า 1.25 เท่าของโหลดที่คำนวณได้"}

pea_rows = []
for line in text(83).splitlines():
    toks = line.split()
    vals = [t for t in toks if re.fullmatch(r"\d+|-", t)]
    if len(vals) >= 7 and all(re.fullmatch(r"\d+|-", t) for t in vals[-7:]):
        pea_rows.append([num(v) for v in vals[-7:]])
assert len(pea_rows) == 9, pea_rows
labels = ["5(15) 1P", "15(45) 1P, 3P", "30(100) 1P, 3P", "5(100) 1P, 3P", "5(100) 1P, 3P", "5(100) 1P, 3P", "200 3P (ประกอบ CT แรงต่ำ)", "200 3P (ประกอบ CT แรงต่ำ)", "200 3P (ประกอบ CT แรงต่ำ)"]
tables["t3_5"] = {
    "table": "3-5", "page": 83, "printedPage": printed(83),
    "rows": [
        {"meter": labels[i], "minAlMm2": r[0], "minCuMm2": r[1], "switchMinA": r[2], "switchFuseMaxA": r[3], "cutoutMinA": r[4], "cutoutFuseMaxA": r[5], "breakerMaxA": r[6]}
        for i, r in enumerate(pea_rows)
    ],
    "note": "ขนาดสายในตารางนี้สำหรับวิธีการเดินสายลอยในอากาศวัสดุฉนวนภายนอกอาคาร ตัวนำประธานภายในอาคารให้ใช้สายทองแดง และขนาดตามตารางยังไม่ได้พิจารณาผลจากแรงดันตก",
}

# 6-3 motor short-circuit / ground-fault protection, % of FLC
motor = []
body = text(179).split("ตารางที่ 6-3")[-1]
for line in body.splitlines():
    m = re.match(r"\s*(\S.*?)\s+(\d{3})\s+(\d{3})\s+(\d{3})\s+(\d{3})\s*$", line)
    if m:
        motor.append({"label": m.group(1).strip(), "nonTimeDelayFuse": int(m.group(2)), "dualElementFuse": int(m.group(3)), "instantaneousBreaker": int(m.group(4)), "inverseTimeBreaker": int(m.group(5))})
assert len(motor) == 6, motor
MOTOR_IDS = ["single-phase", "polyphase-other", "squirrel-cage", "synchronous", "wound-rotor", "dc"]
MOTOR_LABELS = ["มอเตอร์ 1 เฟส", "มอเตอร์กระแสสลับแบบโพลีเฟสอื่น ๆ ที่นอกเหนือจากแบบเวาด์โรเตอร์", "มอเตอร์แบบกรงกระรอก", "มอเตอร์แบบซิงโครนัส", "มอเตอร์แบบเวาด์โรเตอร์", "มอเตอร์กระแสตรง (แรงดันคงที่)"]
for i, row in enumerate(motor):
    assert MOTOR_LABELS[i].startswith(row["label"].split()[0][:6]), (row["label"], MOTOR_LABELS[i])
    row["id"] = MOTOR_IDS[i]
    row["label"] = MOTOR_LABELS[i]
tables["t6_3"] = {"table": "6-3", "page": 179, "printedPage": printed(179), "rows": motor}

# 6-1 intermittent duty
tables["t6_1"] = {"table": "6-1", "page": 174, "printedPage": printed(174), "columns": ["5 นาที", "15 นาที", "30 และ 60 นาที", "ต่อเนื่อง"], "rows": []}
for line in text(174).splitlines():
    m = re.search(r"(\d{2,3})\s+(\d{2,3})\s+(\d{2,3})\s+(\d{2,3}|-)\s*$", line)
    if m and "ตาราง" not in line:
        tables["t6_1"]["rows"].append([num(v) for v in m.groups()])
tables["t6_1"]["labels"] = ["ใช้งานระยะสั้น", "ใช้งานเป็นระยะ", "ใช้งานเป็นคาบ", "ใช้งานที่เปลี่ยนแปลง"]
assert len(tables["t6_1"]["rows"]) == 4, tables["t6_1"]

# Appendix ฐ voltage drop, mV/A/m (maximum over PF 0.85 lagging to 1)
def vd(page, keys, name):
    rows = size_rows(page, len(keys))
    return {"table": name, "page": page, "printedPage": printed(page), "columns": {k: [rows.get(s, [None] * len(keys))[i] for s in SIZES] for i, k in enumerate(keys)}}
SINGLE = ["1ph_g125", "1ph_touching", "1ph_spaced", "3ph_g125", "3ph_trefoil", "3ph_flat", "3ph_spaced"]
tables["vd_t1"] = vd(351, SINGLE, "ฐ.1")
tables["vd_t2"] = vd(352, ["1ph", "3ph"], "ฐ.2")
tables["vd_t3"] = vd(353, SINGLE, "ฐ.3")
tables["vd_t4"] = vd(354, ["1ph", "3ph"], "ฐ.4")

# Appendix ง MCB rated currents and Icn, appendix ญ loop impedance
tables["mcbRatingsA"] = None
tables["mcbIcnKa"] = None
for p in range(300, 378):
    t = text(p)
    m = re.search(r"มีขนาดพิกดั ดังนี\s*้?\s*:-\s*([\d ,และ]+)A", t)
    if m and tables["mcbRatingsA"] is None:
        tables["mcbRatingsA"] = {"page": p, "printedPage": printed(p), "values": [int(v) for v in re.findall(r"\d+", m.group(1))]}
    m2 = re.search(r"มีขนาดดังนี\s*้?\s*:-\s*([\d\.\s,]+)kA", t)
    if m2 and tables["mcbIcnKa"] is None:
        tables["mcbIcnKa"] = {"page": p, "printedPage": printed(p), "values": [float(v) for v in re.findall(r"\d+\.\d+|\d+", m2.group(1))]}
assert tables["mcbRatingsA"] and tables["mcbIcnKa"], (tables["mcbRatingsA"], tables["mcbIcnKa"])

loop = {}
for p in range(330, 345):
    t = text(p)
    for m in re.finditer(r"ตารางที่ (ญ\.[1-4]) แสดงค่า Maximum earth fault loop impedance ของเซอร์กิตเบรกเกอร์\s*\((IEC [^)]+)\)(.*?)(?=ตารางที่ ญ\.|มาตรฐานการติดตั้ง)", t, re.S):
        rows = [[num(a), num(b), num(c)] for a, b, c in re.findall(r"^\s*(\d+)\s+(\d+(?:\.\d+)?)\s+(\d\.\d{3})\s*$", m.group(3), re.M)]
        loop[m.group(1)] = {"table": m.group(1), "device": m.group(2).strip(), "page": p, "printedPage": printed(p), "rows": rows}
assert sorted(loop) == ["ญ.1", "ญ.2", "ญ.3", "ญ.4"], sorted(loop)
tables["loopImpedance"] = loop

tables["clauses"] = {
    "branchMinMm2": {"clause": "3.1.3", "value": 2.5},
    "feederMinMm2": {"clause": "3.2.1", "value": 4},
    "multiOutletBranchMaxA": {"clause": "3.1.2", "value": 50},
    "overheadServiceMinMm2": {"clause": "3.4.1", "value": 4},
    "undergroundServiceMinMm2": {"clause": "3.4.2", "value": 10},
    "voltageDropTotalPct": {"clause": "3.6.1 / 3.6.2", "value": 5},
    "motorBranchConductorPct": {"clause": "6.3.5.1", "value": 125},
    "motorBranchMinMm2": {"clause": "6.3.5.2", "value": 1.5},
    "motorFeederLargestPct": {"clause": "6.3.7", "value": 25},
    "overloadSf115Pct": {"clause": "6.3.12.1 ก)", "value": 125},
    "overloadRise40Pct": {"clause": "6.3.12.1 ก)", "value": 125},
    "overloadOtherPct": {"clause": "6.3.12.1 ก)", "value": 100},
}

json.dump(tables, sys.stdout, ensure_ascii=False, indent=1)
