# 生成导入测试 fixtures：测试表格.xlsx / 测试表格.csv / 测试题库.pdf
import zipfile

rows = [
    ["题干", "选项A", "选项B", "选项C", "选项D", "答案", "解析"],
    ["1+1 等于几？", "2", "3", "4", "", "B", "因为 1+1=2"],
    ["下列哪些是偶数？", "1", "2", "3", "4", "BD", "2 和 4 是偶数"],
    ["地球是圆的。", "", "", "", "", "对", "地球近似球体"],
    ["简述光合作用。", "", "", "", "", "光反应和暗反应两个阶段", ""],
]

# sharedStrings
shared, idx = [], {}
def si(s):
    if s == "": return None
    if s not in idx:
        idx[s] = len(shared); shared.append(s)
    return idx[s]

def col(n):
    s = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s

sheet_rows = []
for ri, row in enumerate(rows, 1):
    cells = []
    for ci, val in enumerate(row):
        if val == "": continue
        i = si(val)
        cells.append(f'<c r="{col(ci)}{ri}" t="s"><v>{i}</v></c>')
    sheet_rows.append(f'<row r="{ri}">' + "".join(cells) + "</row>")

content_types = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'
rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
workbook = '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="题目" sheetId="1" r:id="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></sheets></workbook>'
wb_rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>'
sst = '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="%d" uniqueCount="%d">%s</sst>' % (len(shared), len(shared), "".join("<si><t>%s</t></si>" % s.replace("&", "&amp;").replace("<", "&lt;") for s in shared))
sheet = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>%s</sheetData></worksheet>' % "".join(sheet_rows)

with zipfile.ZipFile("测试表格.xlsx", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", content_types)
    z.writestr("_rels/.rels", rels)
    z.writestr("xl/workbook.xml", workbook)
    z.writestr("xl/_rels/workbook.xml.rels", wb_rels)
    z.writestr("xl/sharedStrings.xml", sst)
    z.writestr("xl/worksheets/sheet1.xml", sheet)

csv = "题干,选项A,选项B,选项C,选项D,答案,解析\n" + "\n".join(",".join(r) for r in rows[1:]) + "\n"
open("测试表格.csv", "w", encoding="utf-8").write(csv)

# 手写最小 PDF（未压缩内容流，ASCII 文本）
content = """BT /F1 12 Tf 72 720 Td (1. What is 1+1?) Tj T* (A. 2) Tj T* (B. 3) Tj T* (C. 4) Tj T* (Answer: A) Tj T* (Analysis: because 1+1=2) Tj T* Td (2. Which are even numbers?) Tj T* (A. 1) Tj T* (B. 2) Tj T* (C. 3) Tj T* (D. 4) Tj T* (Answer: BD) Tj T* (Analysis: 2 and 4 are even) Tj ET"""
objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length %d >>\nstream\n%s\nendstream" % (len(content), content),
]
pdf = "%PDF-1.4\n"
offsets = []
for i, body in enumerate(objs, 1):
    offsets.append(len(pdf))
    pdf += "%d 0 obj\n%s\nendobj\n" % (i, body)
xref_pos = len(pdf)
pdf += "xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
for off in offsets:
    pdf += "%010d 00000 n \n" % off
pdf += "trailer\n<< /Root 1 0 R /Size %d >>\n%%%%EOF\n" % (len(objs) + 1)
open("测试题库.pdf", "wb").write(pdf.encode("latin1"))
print("fixtures done")
