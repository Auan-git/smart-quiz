"""
解析 阅读.docx 和 听力.docx，提取所有题目生成 questions.json
"""
import docx
import json
import re
import os

def extract_chinese(text):
    return ''.join(re.findall(r'[一-鿿]', text))

def has_chinese(text):
    return bool(re.search(r'[一-鿿]', text))

def strip_chinese(text):
    return re.sub(r'\s*[一-鿿]+', '', text).strip()

def make_question(q_text='', answer=-1):
    return {
        'question': q_text,
        'options': [],
        'answer': answer,
        'explanation': ''
    }

def parse_reading(filepath):
    """解析阅读 docx"""
    doc = docx.Document(filepath)
    lines = [p.text.strip() for p in doc.paragraphs if p.text.strip()]

    sections = []
    sec = None
    q = None
    section_q_count = 0
    last_qnum = 0  # 上一题的题号

    def save_q():
        nonlocal q, sec, section_q_count
        if q and sec and len(q['options']) >= 3:
            sec['questions'].append(q)
            section_q_count += 1
            q = None

    def new_section(title):
        nonlocal sec, q, section_q_count
        save_q()
        if sec and sec['questions']:
            sections.append(sec)
        sec = {'title': title, 'type': 'reading', 'questions': []}
        q = None
        section_q_count = 0

    for line in lines:
        # === 选项 A) / A. / A . / A.xxx ===
        opt_m = re.match(r'\s*([A-D])\s*[\)\.]\s*(.+)', line)
        if opt_m and q:
            label = opt_m.group(1)
            text = opt_m.group(2).strip()
            ch = extract_chinese(text)
            en = strip_chinese(text)
            q['options'].append({'label': label, 'text': en or text, 'hint': ch})
            continue

        # === 独立中文行（答案解析） ===
        if has_chinese(line) and q and q['options']:
            ch = extract_chinese(line)
            if len(ch) > 3:
                q['explanation'] = ch
                # 匹配到选项
                for j, opt in enumerate(q['options']):
                    if opt.get('hint') and len(set(ch) & set(opt['hint'])) > 1:
                        q['answer'] = j
                        break
            continue

        # === 题目 (数字. 或 数字) ) ===
        qm = re.match(r'(\d+)[\)\.]\s*(.+)', line)
        if qm:
            qnum = int(qm.group(1))
            qtext = qm.group(2).strip()

            # 跳过选项误匹配 (如 "A.Multimedia" 不应该匹配为题目)
            if re.match(r'[A-D][\.\)\s]', qtext) and len(qtext) < 30:
                # 可能是 "A.xxx" 格式的选项
                if q:
                    ch = extract_chinese(qtext)
                    en = strip_chinese(qtext)
                    q['options'].append({'label': qtext[0], 'text': en or qtext, 'hint': ch})
                continue

            # 先保存上一题（如果有的话）
            save_q()

            # 检测章节边界（保存后 section_q_count 已更新）
            new_sec = False
            if section_q_count > 0:
                # 41-55范围的章节都是5题一组
                if 41 <= qnum <= 55 and section_q_count >= 5:
                    new_sec = True
                # 题号从大跳到小 → 新章节（如 Q45→Q1, Q55→Q46）
                elif qnum <= 10 and last_qnum > 40:
                    new_sec = True
                elif 41 <= qnum <= 45 and last_qnum > 55:
                    new_sec = True

            last_qnum = qnum

            if new_sec:
                if sec and sec['questions']:
                    sections.append(sec)
                sec = None
                section_q_count = 0

            # 初始化section
            if sec is None:
                # 推断标题
                if qnum <= 10 and len(sections) >= 3:
                    title = '四篇阅读'
                elif 41 <= qnum <= 45:
                    pn = len([s for s in sections if 'Passage' in s['title']]) + 1
                    title = f'Passage {pn}' if pn <= 3 else f'真题{len([s for s in sections if "真题" in s["title"]])+1}'
                elif 46 <= qnum <= 55:
                    zn = len([s for s in sections if '真题' in s['title']]) + 1
                    title = f'真题{zn}'
                else:
                    title = f'阅读{len(sections)+1}'
                sec = {'title': title, 'type': 'reading', 'questions': []}
                section_q_count = 0

            # 创建新题目（暂不保存，等选项收集完再保存）
            q = make_question(qtext)
            continue

    # 保存最后的
    save_q()
    if sec and sec['questions']:
        sections.append(sec)

    return sections


def parse_listening(filepath):
    """解析听力 docx"""
    doc = docx.Document(filepath)
    lines = [p.text.strip() for p in doc.paragraphs if p.text.strip()]

    sections = []
    sec = None
    q = None
    option_buffer = []  # 用于没有题号的问题

    def save_q():
        nonlocal q, sec
        if q and sec and len(q['options']) >= 3:
            sec['questions'].append(q)
            q = None

    def flush_options():
        """将缓冲的选项分组为题目（每4个一组）"""
        nonlocal option_buffer, q, sec
        while len(option_buffer) >= 4:
            group = option_buffer[:4]
            option_buffer = option_buffer[4:]
            if sec is None:
                sec = {'title': '听力', 'type': 'listening', 'questions': []}
            new_q = make_question()
            new_q['options'] = group
            sec['questions'].append(new_q)

    for line in lines:
        # === 章节标题 ===
        sec_m = re.match(r'^(Unit\s*\d+|Talk\s*\d+|Passage\s*\d+)', line)
        if sec_m:
            save_q()
            flush_options()
            if sec and sec['questions']:
                sections.append(sec)

            header = sec_m.group(0).strip()
            # 检查是否同一行还有题目内容 (如 "Talk 3：\n1. (a) ...")
            rest = line[sec_m.end():].strip()
            rest = re.sub(r'^[：:\s]+', '', rest)

            sec = {'title': header, 'type': 'listening', 'questions': []}
            q = None
            option_buffer = []

            if rest:
                # 同一行的剩余部分是题目
                qm = re.match(r'(\d+)[\.\)]\s*\(?([a-d])\)?[\.\s]\s*(.+)', rest)
                if qm:
                    q = make_question(qm.group(3).strip())
                    q['options'].append({
                        'label': qm.group(2).upper(),
                        'text': strip_chinese(qm.group(3).strip()),
                        'hint': extract_chinese(qm.group(3))
                    })
            continue

        # === 纯数字题号 ===
        if re.match(r'^\d{1,2}$', line):
            save_q()
            flush_options()
            q = make_question(f'Question {line}')
            continue

        # === 题目 数字. (a) xxx (Talk模式) ===
        qm_talk = re.match(r'(\d+)[\.\)]\s*\(?([a-d])\)?[\.\)\s]\s*(.+)', line)
        if qm_talk:
            save_q()
            flush_options()
            q = make_question(qm_talk.group(3).strip())
            label = qm_talk.group(2).upper()
            q['options'].append({
                'label': label,
                'text': strip_chinese(qm_talk.group(3).strip()),
                'hint': extract_chinese(qm_talk.group(3))
            })
            continue

        # === 题目 数字. xxx (普通模式) ===
        qm = re.match(r'(\d+)[\.\)]\s*(.+)', line)
        if qm:
            qtext = qm.group(2).strip()
            # 排除选项行
            if not re.match(r'\(?[a-dA-D]\)?[\.\)\s]', qtext):
                save_q()
                flush_options()
                q = make_question(qtext)
                continue

        # === 选项 (a) xxx, A. xxx, A) xxx ===
        opt_m = re.match(r'\s*\(?([a-dA-D])\)?[\.\)]\s*(.+)', line)
        if opt_m:
            label = opt_m.group(1).upper()
            text = opt_m.group(2).strip()
            ch = extract_chinese(text)
            en = strip_chinese(text)

            opt_obj = {'label': label, 'text': en or text, 'hint': ch}

            if q is not None:
                q['options'].append(opt_obj)
            else:
                # 缓冲选项（用于没有题号的单元）
                option_buffer.append(opt_obj)
            continue

        # === 无前缀选项 (b) xxx ===
        opt_m2 = re.match(r'\(([a-d])\)\s*(.+)', line)
        if opt_m2:
            label = opt_m2.group(1).upper()
            text = opt_m2.group(2).strip()
            ch = extract_chinese(text)
            en = strip_chinese(text)
            opt_obj = {'label': label, 'text': en or text, 'hint': ch}
            if q is not None:
                q['options'].append(opt_obj)
            else:
                option_buffer.append(opt_obj)
            continue

        # === 独立中文行 ===
        if has_chinese(line) and q and q['options']:
            ch = extract_chinese(line)
            if len(ch) > 3:
                q['explanation'] = ch
                for j, opt in enumerate(q['options']):
                    if opt.get('hint') and len(set(ch) & set(opt['hint'])) > 1:
                        q['answer'] = j
                        break
            continue

    # 保存最后的
    save_q()
    flush_options()
    if sec and sec['questions']:
        sections.append(sec)

    return sections


def infer_answers(sections):
    """推断正确答案"""
    for section in sections:
        for q in section['questions']:
            if q['answer'] >= 0:
                continue
            # 只有一个选项有中文注释
            hinted = [(j, opt) for j, opt in enumerate(q['options']) if opt.get('hint') and len(opt['hint']) > 2]
            if len(hinted) == 1:
                q['answer'] = hinted[0][0]
                q['explanation'] = q['options'][hinted[0][0]].get('hint', '')
            elif len(hinted) > 1:
                best_j = max(hinted, key=lambda x: len(x[1].get('hint', '')))[0]
                q['answer'] = best_j
                q['explanation'] = q['options'][best_j].get('hint', '')


def main():
    base = os.path.dirname(os.path.abspath(__file__))

    # 解析阅读
    reading_sections = parse_reading(os.path.join(base, '阅读.docx'))
    infer_answers(reading_sections)

    # 解析听力
    listening_sections = parse_listening(os.path.join(base, '听力.docx'))
    infer_answers(listening_sections)

    all_sections = reading_sections + listening_sections

    # 全局ID + 清理
    qid = 0
    for s in all_sections:
        for q in s['questions']:
            q['id'] = f'q{qid}'
            qid += 1
            q['options'] = [f"{o['label']}. {o['text']}" for o in q['options']]

    total = qid
    answered = sum(1 for s in all_sections for q in s['questions'] if q['answer'] >= 0)

    print(f"解析完成: {len(all_sections)}章节, {total}题, 已知答案{answered}")

    for s in all_sections:
        a = sum(1 for q in s['questions'] if q['answer'] >= 0)
        print(f"  {s['title']}: {len(s['questions'])}题, 答案{a}")

    # 生成 JSON
    json_path = os.path.join(base, 'questions.json')
    with open(json_path, 'w', encoding='utf-8') as f:
        json.dump({'sections': all_sections}, f, ensure_ascii=False, indent=2)

    # 生成 JS (用于 file:// 直接打开)
    js_path = os.path.join(base, 'questions.js')
    with open(js_path, 'w', encoding='utf-8') as f:
        f.write('// Auto-generated by parse_questions.py\n')
        f.write('window.QUESTIONS_DATA = ')
        json.dump({'sections': all_sections}, f, ensure_ascii=False, indent=2)
        f.write(';\n')

    print(f"\n已生成 {json_path}")
    print(f"已生成 {js_path}")

if __name__ == '__main__':
    main()
