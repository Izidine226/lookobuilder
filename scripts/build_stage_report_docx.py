from __future__ import annotations

from pathlib import Path
import re

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

from report_assets import ASSET_DIR, generate_report_assets


ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "output" / "documents"
OUT_DOCX = OUT_DIR / "Rapport_de_stage_LOOKO_DEVADORY.docx"

ACCENT = RGBColor(46, 116, 181)
DARK = RGBColor(31, 77, 120)
INK = RGBColor(20, 30, 40)
MUTED = RGBColor(95, 103, 112)
LIGHT_FILL = "F4F6F9"
TABLE_FILL = "E8EEF5"
CODE_APPENDIX: list[dict[str, str | int]] = []


def set_run_font(run, name="Calibri", size=None, color=None, bold=None, italic=None):
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:ascii"), name)
    run._element.rPr.rFonts.set(qn("w:hAnsi"), name)
    if size is not None:
        run.font.size = Pt(size)
    if color is not None:
        run.font.color.rgb = color
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_paragraph_spacing(paragraph, before=0, after=8, line=1.333):
    pf = paragraph.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line


def shade_paragraph(paragraph, fill=LIGHT_FILL):
    p_pr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), fill)
    p_pr.append(shd)


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for m, v in [("top", top), ("start", start), ("bottom", bottom), ("end", end)]:
        node = tc_mar.find(qn(f"w:{m}"))
        if node is None:
            node = OxmlElement(f"w:{m}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(v))
        node.set(qn("w:type"), "dxa")


def set_table_width(table, widths_inches):
    table.autofit = False
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for row in table.rows:
        for i, cell in enumerate(row.cells):
            if i < len(widths_inches):
                cell.width = Inches(widths_inches[i])
                tc_pr = cell._tc.get_or_add_tcPr()
                tc_w = tc_pr.first_child_found_in("w:tcW")
                if tc_w is None:
                    tc_w = OxmlElement("w:tcW")
                    tc_pr.append(tc_w)
                tc_w.set(qn("w:w"), str(int(widths_inches[i] * 1440)))
                tc_w.set(qn("w:type"), "dxa")
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_margins(cell)


def clear_table_borders(table):
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.first_child_found_in("w:tblBorders")
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = f"w:{edge}"
        element = borders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            borders.append(element)
        element.set(qn("w:val"), "nil")


def mark_first_row_header(table):
    if not table.rows:
        return
    tr_pr = table.rows[0]._tr.get_or_add_trPr()
    existing = tr_pr.find(qn("w:tblHeader"))
    if existing is None:
        tbl_header = OxmlElement("w:tblHeader")
        tbl_header.set(qn("w:val"), "true")
        tr_pr.append(tbl_header)


def enable_update_fields_on_open(doc: Document):
    settings = doc.settings._element
    existing = settings.find(qn("w:updateFields"))
    if existing is None:
        existing = OxmlElement("w:updateFields")
        settings.append(existing)
    existing.set(qn("w:val"), "true")


def set_image_alt(inline_shape, title: str, description: str):
    doc_pr = inline_shape._inline.docPr
    doc_pr.set("title", title)
    doc_pr.set("descr", description)


def add_picture(doc, rel_path: str, width: float, title: str, description: str):
    path = ROOT / rel_path
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run()
    inline = run.add_picture(str(path), width=Inches(width))
    set_image_alt(inline, title, description)
    set_paragraph_spacing(paragraph, before=4, after=4, line=1.0)
    return inline


def figure(doc, rel_path: str, caption: str, width: float = 6.4):
    add_picture(doc, rel_path, width, caption, caption)
    cap = doc.add_paragraph(style="FigureCaption")
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = cap.add_run(caption)
    set_run_font(run, size=9, color=MUTED, italic=True)
    doc.add_paragraph()


TOC_FALLBACK_LINES = [
    "1. Introduction générale",
    "2. Présentation de DEVADORY",
    "3. Contexte, objectifs et cadre officiel du projet LOOKO",
    "4. Missions réalisées pendant le stage",
    "5. Architecture technique et stack logicielle",
    "6. Développement frontend et expérience utilisateur",
    "7. Pipeline IA, prompt engineering et production vidéo",
    "8. Exports, logs et observabilité",
    "9. Analyse détaillée du code",
    "10. Tests, difficultés techniques et améliorations",
    "11. Production de contenus et déploiement réseaux sociaux",
    "12. Bilan personnel",
    "13. Conclusion",
    "14. Bibliographie / Webographie",
    "15. Glossaire",
    "Annexes techniques",
]

FIGURE_FALLBACK_LINES = [
    "Figure 1 - Architecture globale de LOOKO : frontend, logique serveur, Supabase, jobs et providers IA.",
    "Figure 2 - Schéma relationnel simplifié des principales tables du pipeline LOOKO.",
    "Figure 3 - Interface réelle de création de projet LOOKO.",
    "Figure 4 - Diagramme de séquence de création d'un projet LOOKO.",
    "Figure 5 - Interface réelle du catalogue de personnages.",
    "Figure 6 - Interface réelle du catalogue de lieux.",
]


def add_field_result_text(field, lines: list[str]):
    for idx, line in enumerate(lines):
        if idx:
            br_run = OxmlElement("w:r")
            br = OxmlElement("w:br")
            br_run.append(br)
            field.append(br_run)
        run = OxmlElement("w:r")
        text = OxmlElement("w:t")
        text.set(qn("xml:space"), "preserve")
        text.text = line
        run.append(text)
        field.append(run)


def add_updatable_field(paragraph, instruction: str, fallback_lines: list[str]):
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), instruction)
    fld.set(qn("w:dirty"), "true")
    add_field_result_text(fld, fallback_lines)
    paragraph._p.append(fld)


def add_toc_field(doc):
    paragraph = doc.add_paragraph()
    set_paragraph_spacing(paragraph, before=4, after=12, line=1.15)
    add_updatable_field(
        paragraph,
        r'TOC \o "1-3" \h \z \u',
        TOC_FALLBACK_LINES,
    )


def add_table_of_figures_field(doc):
    paragraph = doc.add_paragraph()
    set_paragraph_spacing(paragraph, before=4, after=12, line=1.15)
    add_updatable_field(
        paragraph,
        r'TOC \h \z \t "FigureCaption,1"',
        FIGURE_FALLBACK_LINES,
    )


def front_matter_line(doc, text: str):
    paragraph = doc.add_paragraph()
    set_paragraph_spacing(paragraph, before=0, after=2, line=1.12)
    paragraph.paragraph_format.left_indent = Inches(0.18)
    run = paragraph.add_run(text)
    set_run_font(run, size=10.5, color=INK)
    return paragraph


def add_page_number(paragraph):
    run = paragraph.add_run()
    fld_char1 = OxmlElement("w:fldChar")
    fld_char1.set(qn("w:fldCharType"), "begin")
    instr_text = OxmlElement("w:instrText")
    instr_text.set(qn("xml:space"), "preserve")
    instr_text.text = "PAGE"
    fld_char2 = OxmlElement("w:fldChar")
    fld_char2.set(qn("w:fldCharType"), "end")
    run._r.append(fld_char1)
    run._r.append(instr_text)
    run._r.append(fld_char2)


def configure_styles(doc: Document):
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
    normal.font.size = Pt(11)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_after = Pt(8)
    normal.paragraph_format.line_spacing = 1.333

    for name, size, color, before, after in [
        ("Heading 1", 16, ACCENT, 18, 10),
        ("Heading 2", 13, ACCENT, 12, 6),
        ("Heading 3", 12, DARK, 8, 4),
    ]:
        style = doc.styles[name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
        style.font.size = Pt(size)
        style.font.color.rgb = color
        style.font.bold = True
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.line_spacing = 1.208

    if "CodeBlock" not in [s.name for s in doc.styles]:
        style = doc.styles.add_style("CodeBlock", 1)
    else:
        style = doc.styles["CodeBlock"]
    style.font.name = "Courier New"
    style._element.rPr.rFonts.set(qn("w:ascii"), "Courier New")
    style._element.rPr.rFonts.set(qn("w:hAnsi"), "Courier New")
    style.font.size = Pt(8.2)
    style.font.color.rgb = RGBColor(30, 35, 42)
    style.paragraph_format.space_before = Pt(0)
    style.paragraph_format.space_after = Pt(0)
    style.paragraph_format.line_spacing = 1.0

    if "CaptionSmall" not in [s.name for s in doc.styles]:
        style = doc.styles.add_style("CaptionSmall", 1)
    else:
        style = doc.styles["CaptionSmall"]
    style.font.name = "Calibri"
    style.font.size = Pt(9)
    style.font.italic = True
    style.font.color.rgb = MUTED
    style.paragraph_format.space_after = Pt(4)

    if "FigureCaption" not in [s.name for s in doc.styles]:
        style = doc.styles.add_style("FigureCaption", 1)
    else:
        style = doc.styles["FigureCaption"]
    style.font.name = "Calibri"
    style._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
    style._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
    style.font.size = Pt(9)
    style.font.italic = True
    style.font.color.rgb = MUTED
    style.paragraph_format.space_after = Pt(4)


def add_footer(doc: Document):
    section = doc.sections[0]
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    r = footer.add_run("Rapport de stage - LOOKO / DEVADORY - Page ")
    set_run_font(r, size=9, color=MUTED)
    add_page_number(footer)


def p(doc, text="", bold=False, italic=False, color=None, align=None, after=8):
    paragraph = doc.add_paragraph()
    if align is not None:
        paragraph.alignment = align
    set_paragraph_spacing(paragraph, after=after)
    run = paragraph.add_run(text)
    set_run_font(run, size=11, color=color or INK, bold=bold, italic=italic)
    return paragraph


def h1(doc, text):
    return doc.add_heading(text, level=1)


def h2(doc, text):
    return doc.add_heading(text, level=2)


def h3(doc, text):
    return doc.add_heading(text, level=3)


def bullet(doc, text):
    paragraph = doc.add_paragraph(style="List Bullet")
    set_paragraph_spacing(paragraph, after=4, line=1.208)
    run = paragraph.add_run(text)
    set_run_font(run, size=11, color=INK)
    return paragraph


def numbered(doc, text):
    paragraph = doc.add_paragraph(style="List Number")
    set_paragraph_spacing(paragraph, after=4, line=1.208)
    run = paragraph.add_run(text)
    set_run_font(run, size=11, color=INK)
    return paragraph


def callout(doc, title, text):
    para = doc.add_paragraph()
    shade_paragraph(para, LIGHT_FILL)
    set_paragraph_spacing(para, before=4, after=2, line=1.25)
    r = para.add_run(title)
    set_run_font(r, size=10.5, color=DARK, bold=True)
    para2 = doc.add_paragraph()
    shade_paragraph(para2, LIGHT_FILL)
    set_paragraph_spacing(para2, before=0, after=8, line=1.25)
    r2 = para2.add_run(text)
    set_run_font(r2, size=10.5, color=INK)


def table(doc, headers, rows, widths):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    set_table_width(t, widths)
    hdr = t.rows[0].cells
    tr_pr = t.rows[0]._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)
    for i, head in enumerate(headers):
        set_cell_shading(hdr[i], TABLE_FILL)
        hdr[i].text = ""
        para = hdr[i].paragraphs[0]
        run = para.add_run(head)
        set_run_font(run, size=9.5, color=DARK, bold=True)
    for row in rows:
        cells = t.add_row().cells
        for i, value in enumerate(row):
            cells[i].text = ""
            para = cells[i].paragraphs[0]
            run = para.add_run(value)
            set_run_font(run, size=9.3, color=INK)
            set_paragraph_spacing(para, after=0, line=1.15)
    set_table_width(t, widths)
    doc.add_paragraph()
    return t


def read_snippet(rel_path: str, start: int, end: int) -> str:
    path = ROOT / rel_path
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except UnicodeDecodeError:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    start = max(start, 1)
    end = min(end, len(lines))
    out = []
    for no in range(start, end + 1):
        out.append(f"{no:>4} | {repair_mojibake(lines[no - 1])}")
    return "\n".join(out)


def repair_mojibake(text: str) -> str:
    """Display helper only: repair common UTF-8-as-Windows-1252 artifacts."""
    if not any(marker in text for marker in ("Ã", "Â", "â")):
        return text
    try:
        return text.encode("cp1252").decode("utf-8")
    except UnicodeError:
        return text


def code_block(doc, title, rel_path, start, end, note):
    caption = doc.add_paragraph(style="CaptionSmall")
    source_name = Path(rel_path).name
    caption.add_run(
        f"L'extrait suivant provient de {source_name}. Il illustre le point technique suivant : {note} Le code complet est regroupé en Annexe C."
    )
    code = read_snippet(rel_path, start, end)
    CODE_APPENDIX.append(
        {
            "title": title,
            "rel_path": rel_path,
            "start": start,
            "end": end,
            "note": note,
            "code": code,
        }
    )
    lines = [line for line in code.splitlines() if line.strip()]
    for line in lines[:5]:
        para = doc.add_paragraph(style="CodeBlock")
        shade_paragraph(para, "F7F7F7")
        run = para.add_run(line[:150])
        set_run_font(run, name="Courier New", size=8.2, color=RGBColor(35, 40, 46))
    doc.add_paragraph()


def code_explanation(doc, points):
    heading = doc.add_paragraph()
    set_paragraph_spacing(heading, before=2, after=2, line=1.15)
    run = heading.add_run("Lecture technique du code")
    set_run_font(run, size=10.2, color=DARK, bold=True)

    for label, text in points:
        paragraph = doc.add_paragraph(style="List Bullet")
        set_paragraph_spacing(paragraph, after=3, line=1.15)
        lead = paragraph.add_run(f"{label} : ")
        set_run_font(lead, size=10.4, color=ACCENT, bold=True)
        body = paragraph.add_run(text)
        set_run_font(body, size=10.4, color=INK)


def appendix_code_block(doc, entry):
    caption = doc.add_paragraph(style="CaptionSmall")
    caption.add_run(
        f"{entry['title']} - {entry['rel_path']}:{entry['start']}-{entry['end']}. {entry['note']}"
    )
    for line in str(entry["code"]).splitlines():
        para = doc.add_paragraph(style="CodeBlock")
        shade_paragraph(para, "F7F7F7")
        run = para.add_run(line[:150])
        set_run_font(run, name="Courier New", size=8.0, color=RGBColor(35, 40, 46))
    doc.add_paragraph()


def add_cover(doc):
    logo_table = doc.add_table(rows=1, cols=2)
    clear_table_borders(logo_table)
    mark_first_row_header(logo_table)
    set_table_width(logo_table, [3.25, 3.25])
    left = logo_table.rows[0].cells[0]
    right = logo_table.rows[0].cells[1]
    for cell in (left, right):
        cell.text = ""
        set_cell_margins(cell, top=0, bottom=0, start=0, end=0)
    lp = left.paragraphs[0]
    lp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    lr = lp.add_run()
    utjj = ASSET_DIR / "utjj_logo.png"
    if utjj.exists():
        inline = lr.add_picture(str(utjj), width=Inches(1.75))
        set_image_alt(inline, "Logo Université Toulouse Jean Jaurès", "Logo de l'établissement d'enseignement.")
    else:
        set_run_font(lr, size=10, color=MUTED, bold=True)
        lr.text = "Université Toulouse - Jean Jaurès"
    rp = right.paragraphs[0]
    rp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    rr = rp.add_run()
    devadory = ASSET_DIR / "devadory_logo.png"
    if devadory.exists():
        inline = rr.add_picture(str(devadory), width=Inches(1.85))
        set_image_alt(inline, "Logo DEVADORY", "Logo de l'organisme d'accueil.")
    else:
        rr.text = "DEVADORY"
        set_run_font(rr, size=18, color=INK, bold=True)

    doc.add_paragraph()
    kicker = doc.add_paragraph()
    kicker.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = kicker.add_run("RAPPORT DE STAGE - LICENCE 3 INFORMATIQUE")
    set_run_font(run, size=11, color=ACCENT, bold=True)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(title, before=36, after=8, line=1.1)
    r = title.add_run("Conception et amélioration d'une plateforme interne de production vidéo par intelligence artificielle")
    set_run_font(r, size=25, color=RGBColor(0, 0, 0), bold=True)

    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    set_paragraph_spacing(subtitle, after=16, line=1.2)
    r = subtitle.add_run("Projet LOOKO - DEVADORY")
    set_run_font(r, size=16, color=DARK, bold=True)

    p(doc, "Sous-titre : développement frontend, architecture d'application, prompt engineering, automatisation vidéo, export multi-outils et déploiement social media.", align=WD_ALIGN_PARAGRAPH.CENTER, color=MUTED)

    meta = doc.add_table(rows=5, cols=2)
    clear_table_borders(meta)
    mark_first_row_header(meta)
    set_table_width(meta, [3.25, 3.25])
    rows = [
        (("Étudiant", "Nebie Izidine"), ("Formation", "MI02L3 - Licence 3 Informatique SHS")),
        (("Université", "Université Toulouse - Jean Jaurès"), ("Entreprise", "DEVADORY")),
        (("Période", "22/04/2026 - 16/06/2026"), ("Durée", "8 semaines - 280 heures")),
        (("Tuteur entreprise", "Jean-Michel Alandou - Co-fondateur & CTO"), ("Tuteur universitaire", "Abdelhakim Baouya - Enseignant-chercheur")),
        (("Lieu", "Stage effectué à 100 % en télétravail"), ("Année universitaire", "2025-2026")),
    ]
    for ridx, row in enumerate(rows):
        for cidx, (label, value) in enumerate(row):
            cell = meta.rows[ridx].cells[cidx]
            cell.text = ""
            set_cell_margins(cell, top=100, bottom=100, start=140, end=140)
            set_cell_shading(cell, "F4F6F9")
            para = cell.paragraphs[0]
            set_paragraph_spacing(para, after=1, line=1.1)
            lab = para.add_run(label.upper())
            set_run_font(lab, size=8.8, color=MUTED, bold=True)
            para2 = cell.add_paragraph()
            set_paragraph_spacing(para2, after=0, line=1.12)
            val = para2.add_run(value)
            set_run_font(val, size=10.5, color=INK, bold=True)

    callout(
        doc,
        "Objet du rapport",
        "Ce document présente les travaux réalisés autour de LOOKO, une plateforme interne conçue pour transformer une idée narrative en vidéos courtes générées par IA, avec un accent particulier sur le développement frontend, la structuration des prompts, l'intégration de providers IA et la production de contenus pour les réseaux sociaux.",
    )
    doc.add_page_break()


def add_front_matter(doc):
    h1(doc, "Remerciements")
    p(doc, "Je tiens à remercier l'équipe de DEVADORY pour son accueil, sa confiance et l'autonomie qui m'a été donnée pendant ce stage. Le projet LOOKO m'a permis de travailler sur un sujet très actuel, à la frontière entre développement web, intelligence artificielle générative, production audiovisuelle et stratégie digitale.")
    p(doc, "Je remercie également mes encadrants pédagogiques pour le suivi du stage et pour l'exigence méthodologique attendue dans le cadre de la Licence 3 Informatique.")

    h1(doc, "Résumé")
    p(doc, "Ce rapport présente mon stage réalisé au sein de DEVADORY autour du projet LOOKO, une plateforme interne de production de vidéos courtes par intelligence artificielle. L'objectif de LOOKO est de structurer un pipeline complet allant de l'idée de série jusqu'à la vidéo prête à publier sur TikTok, Instagram Reels, YouTube Shorts ou Facebook.")
    p(doc, "Ma mission a principalement porté sur le développement frontend, l'expérience utilisateur, le style de l'application, la création de séries, l'édition d'images, l'export de prompts, la visualisation des logs, la sélection des outils génératifs, la structuration des prompts, la génération d'images et de vidéos, ainsi que la production de contenus et la préparation du lancement des comptes sociaux.")
    p(doc, "Le rapport détaille l'architecture technique de la plateforme, la stack utilisée, le modèle de données, les APIs intégrées, les choix de conception, les difficultés rencontrées et les solutions proposées. Une partie importante est consacrée au prompt engineering et à la manière dont la plateforme adapte les instructions selon les modèles utilisés, notamment Gemini/Nano Banana, Kling, Grok Imagine et Seedance.")
    p(doc, "La convention de stage signée fixe un cadre précis : période, volume horaire, thème officiel, activités confiées, compétences à développer, modalités de télétravail et encadrement. Le rapport reprend ce cadre pour montrer que les contributions décrites correspondent à un travail réel, suivi et évalué.")

    h1(doc, "Sommaire")
    for item in TOC_FALLBACK_LINES:
        front_matter_line(doc, item)

    h1(doc, "Liste des figures")
    p(doc, "Cette partie regroupe les schémas d'architecture et les captures réelles de l'application mobilisés dans le rapport.")
    for item in FIGURE_FALLBACK_LINES:
        front_matter_line(doc, item)
    doc.add_page_break()


def add_company_section(doc):
    h1(doc, "1. Introduction générale")
    p(doc, "À la fin de ma Licence 3 Informatique, je souhaitais réaliser un stage qui me permette de sortir du cadre strictement académique pour travailler sur un projet complet, proche des contraintes réelles d'une entreprise. Je cherchais en particulier une mission où je pourrais mobiliser à la fois le développement web, la structuration de données, l'intégration d'API et la compréhension d'un besoin produit.")
    p(doc, "Le domaine du full-stack m'intéressait car il oblige à comprendre l'application dans son ensemble : ce que voit l'utilisateur, ce qui se passe côté serveur, comment les données sont stockées et comment les erreurs sont traitées. Le sujet de l'intelligence artificielle générative m'intéressait également parce qu'il représente une évolution importante du métier de développeur : il ne suffit plus seulement d'écrire du code, il faut aussi concevoir des workflows capables d'encadrer, d'automatiser et de contrôler des modèles externes.")
    p(doc, "Le stage chez DEVADORY autour de LOOKO correspondait donc très bien à mes objectifs. Il m'a permis de travailler sur une application concrète, avec une interface utilisateur, une base de données, des providers d'IA, des prompts, des logs, des coûts, des exports et des livrables créatifs réellement utilisés dans un processus de production vidéo.")
    p(doc, "L'intelligence artificielle générative a profondément modifié les méthodes de création de contenus numériques. Dans le domaine de la vidéo courte, elle permet aujourd'hui de produire des images, des personnages, des voix, des animations et des séquences complètes sans recourir systématiquement à un tournage classique. Cependant, cette évolution ne supprime pas les contraintes techniques. Au contraire, elle en crée de nouvelles : cohérence des personnages, contrôle des prompts, modération des APIs, coût des générations, stockage des assets, suivi des erreurs et adaptation aux formats sociaux.")
    p(doc, "Le projet LOOKO répond à cette problématique en proposant une plateforme interne qui structure la production de vidéos IA. L'objectif n'est pas simplement d'appeler un modèle génératif, mais de construire une chaîne de production réutilisable, contrôlable et compréhensible par des utilisateurs non techniques.")
    p(doc, "La problématique centrale de mon stage peut être formulée ainsi : comment concevoir une interface et une architecture capables de transformer une idée narrative en séquence vidéo générée par IA, tout en conservant la cohérence visuelle, le contrôle utilisateur et la possibilité d'utiliser plusieurs outils génératifs ?")
    callout(doc, "Problématique", "Concevoir et améliorer une plateforme interne permettant de produire des vidéos courtes par IA en combinant développement web, structuration de données, prompt engineering, APIs génératives, logs, export de prompts et workflow de montage.")

    h1(doc, "2. Présentation de DEVADORY")
    p(doc, "DEVADORY est l'organisme d'accueil de mon stage. L'entreprise évolue dans le domaine du développement numérique, des applications web et des produits logiciels. Elle conçoit des solutions techniques pour répondre à des besoins métiers concrets, avec une logique de rapidité d'exécution, de réutilisation de briques techniques et d'amélioration continue.")
    p(doc, "Dans ce contexte, LOOKO s'inscrit comme un projet interne d'expérimentation et de production autour de la vidéo générée par intelligence artificielle. Le projet permet à l'entreprise de tester une nouvelle chaîne de valeur : transformer des idées, des personnages et des scènes en contenus courts exploitables pour les réseaux sociaux.")
    p(doc, "Le modèle économique de DEVADORY peut être compris autour de trois axes : la prestation de développement logiciel, la création de produits numériques réutilisables et la valorisation de prototypes internes pouvant devenir des offres commerciales. LOOKO entre dans cette logique, car il combine une application interne, un pipeline IA et un support potentiel pour une offre autour de la production vidéo automatisée.")
    table(
        doc,
        ["Élément", "Synthèse"],
        [
            ("Secteur", "Technologie, information, développement logiciel et produits SaaS."),
            ("Activité déclarée", "Programmation informatique, conseil, développement de logiciels et systèmes digitaux."),
            ("Positionnement", "Développer des produits tech rapidement grâce à des briques réutilisables."),
            ("Lien avec LOOKO", "Expérimentation interne autour de la production vidéo IA et de l'automatisation créative."),
        ],
        [1.7, 4.8],
    )
    h2(doc, "2.1 Environnement de travail")
    p(doc, "Le travail s'est organisé autour d'un projet web versionné avec GitLab. Cette organisation a permis de gérer le code source, les évolutions fonctionnelles, les corrections et les itérations. La plateforme étant un produit en évolution rapide, le versionnement était essentiel pour suivre les modifications, revenir sur certaines décisions et intégrer progressivement les nouvelles fonctionnalités.")
    p(doc, "L'environnement technique était celui d'une application web moderne : monorepo, TypeScript, Supabase, providers IA externes, logique serveur et interface riche. Cette configuration m'a placé dans une situation proche d'un projet professionnel réel, avec des contraintes de lisibilité, de modularité, de coûts et de maintenabilité.")
    h2(doc, "2.2 Organisation de l'équipe et suivi du stage")
    p(doc, "Le stage s'est déroulé à 100 % en télétravail. Cette organisation demandait une autonomie importante : il fallait comprendre les objectifs, avancer sur les fonctionnalités, signaler les blocages et documenter les choix sans attendre d'être constamment accompagné physiquement.")
    p(doc, "Le suivi se faisait principalement par visioconférence et messagerie instantanée avec le tuteur de stage, Jean-Michel Alandou, co-fondateur et CTO de DEVADORY. Des points réguliers permettaient de valider les priorités, de discuter des problèmes techniques et d'ajuster le périmètre en fonction des tests réalisés.")
    p(doc, "Pour mon périmètre, les outils les plus importants étaient GitLab pour le code source et le suivi des évolutions, la messagerie instantanée pour les échanges rapides, les réunions en visioconférence pour les décisions et les documents internes pour cadrer le pipeline IA. L'organisation était donc proche d'un mode projet agile léger : objectifs courts, retours fréquents, itérations et amélioration progressive.")


def add_project_context(doc):
    h1(doc, "3. Contexte et objectifs du projet LOOKO")
    p(doc, "LOOKO est une plateforme interne de production de vidéos IA au format vertical. Le projet est né d'un constat : il existe de nombreux outils capables de générer une image ou une vidéo, mais peu de solutions permettent de produire une série cohérente, avec des personnages récurrents, des décors stables, des scènes ordonnées, des prompts contrôlés et un pipeline exploitable à grande échelle.")
    p(doc, "Les documents de cadrage fournis pendant le stage décrivent LOOKO comme un studio IA organisé autour de modules : casting, lieux, accessoires, séquenceur et moteur d'exécution. Cette organisation permet de séparer les assets permanents de la structure narrative. C'est une décision importante, car elle répond directement au problème principal des modèles vidéo : leur tendance à modifier les visages, les décors ou les identités visuelles d'un plan à l'autre.")
    p(doc, "Le nom LOOKO, que j'ai proposé, repose sur l'idée du regard : voir, observer, capter et comprendre. La signature visuelle envisagée avec deux yeux qui s'ouvrent et se ferment traduit cette idée d'attention et de surveillance créative. Cette proposition de nom et d'identité a contribué à donner au projet une direction plus identifiable, à la fois comme outil interne et comme marque potentielle.")
    h2(doc, "3.1 Objectifs fonctionnels")
    for item in [
        "Créer une série à partir d'une idée ou d'un scénario.",
        "Décomposer l'histoire en scènes exploitables.",
        "Gérer un catalogue de personnages et de lieux récurrents.",
        "Générer des images de départ et d'arrivée pour contrôler les vidéos.",
        "Sélectionner un outil génératif selon le besoin : image, vidéo, retouche, export.",
        "Exporter des prompts pour produire la vidéo ailleurs, par exemple sur Grok.",
        "Suivre les logs, les erreurs, les providers et les coûts.",
        "Préparer des clips prêts à monter dans CapCut puis à publier sur les réseaux sociaux.",
    ]:
        bullet(doc, item)
    h2(doc, "3.2 Objectifs techniques")
    p(doc, "Sur le plan informatique, LOOKO devait être plus qu'une interface de génération. La plateforme devait structurer les données, contrôler les appels aux APIs, conserver un historique des générations, adapter les prompts selon les providers et fournir un retour utilisateur compréhensible.")
    table(
        doc,
        ["Besoin technique", "Réponse dans LOOKO"],
        [
            ("Cohérence visuelle", "Catalogue de personnages et lieux avec images et descriptions de référence."),
            ("Modularité IA", "Registry de providers vidéo et image, chaque provider déclarant ses capacités."),
            ("Coûts", "Ledger de crédits avec hold, commit, refund et suivi des usages."),
            ("Tâches longues", "Orchestration via Inngest pour les générations vidéo."),
            ("Debug", "Logs admin, trace_id, provider, modèle, statut et métadonnées."),
            ("Interopérabilité", "Export de prompts, notamment Grok, pour générer hors plateforme."),
        ],
        [2.0, 4.5],
    )
    h2(doc, "3.3 Cadre officiel de la convention")
    p(doc, "La convention de stage fixe un cadre précis : un stage du 22 avril 2026 au 16 juin 2026, à raison de 35 heures par semaine pendant 8 semaines, soit 280 heures. Le thème officiel est la création et l'automatisation de la génération de vidéos courtes via des plateformes d'intelligence artificielle. Le stage a été réalisé à 100 % en télétravail, avec un suivi quotidien par visioconférence et messagerie instantanée, ainsi que des points hebdomadaires d'avancement.")
    table(
        doc,
        ["Élément de convention", "Application dans le rapport"],
        [
            ("Thème", "Création et automatisation de vidéos courtes par IA, matérialisée par la plateforme LOOKO et le pipeline image -> vidéo -> montage."),
            ("Durée", "8 semaines, 280 heures, permettant de couvrir conception, développement, tests, production de contenus et documentation."),
            ("Organisation", "Travail en autonomie en télétravail, avec suivi technique régulier par le CTO de DEVADORY."),
            ("Livrable académique", "Rapport de stage et soutenance, avec mise en avant des compétences informatiques acquises."),
        ],
        [2.1, 4.4],
    )
    h2(doc, "3.4 Alignement entre activités confiées et réalisations")
    table(
        doc,
        ["Activité confiée dans la convention", "Réalisation concrète pendant le stage"],
        [
            ("Utilisation avancée d'outils d'IA générative pour la production et la réalisation de séries vidéo.", "Création des images de la télé-réalité, génération de vidéos, tests de providers, montage des clips dans CapCut et préparation des formats sociaux."),
            ("Prompt Engineering et automatisation du processus de création pour générer les épisodes à grande échelle.", "Structuration des prompts par scènes, images de départ et d'arrivée, prompts adaptés selon les outils, export de prompts pour Grok ou d'autres plateformes."),
            ("Amélioration de l'application interne et optimisation des workflows liés à la vidéo.", "Développement frontend, style, création de série, édition image, sélection d'outil génératif, logs, export, meilleur parcours utilisateur."),
            ("Intégration d'API et d'outils d'IA pour la génération automatisée de vidéos.", "Mise en place d'une architecture multi-providers : Gemini/Nano Banana, Kling, Grok Imagine, Seedance, Supabase, Inngest et LiteLLM."),
        ],
        [3.0, 3.5],
    )
    h2(doc, "3.5 Compétences visées et preuves dans le projet")
    table(
        doc,
        ["Compétence visée", "Preuve dans LOOKO"],
        [
            ("Développement Full Stack et intégration d'API", "Pages Next.js, composants React, actions serveur, routes API, Supabase, appels providers et orchestration de jobs."),
            ("Automatisation de processus et intelligence artificielle", "Pipeline scène -> prompt -> image -> vidéo -> export -> montage, avec logs et gestion des erreurs."),
            ("Gestion de projet technique en autonomie", "Travail GitLab, priorisation des fonctionnalités, documentation interne, itérations de test et livrables de fin de stage."),
            ("Maîtrise des IA génératives et du prompt engineering", "Prompts structurés, adaptation par provider, cohérence des personnages, routing linguistique et export hors plateforme."),
        ],
        [2.4, 4.1],
    )
    h2(doc, "3.6 Journal de bord synthétique")
    p(doc, "La convention mentionne un stage de 8 semaines. Pour rendre le travail plus lisible, le tableau suivant synthétise une progression plausible et cohérente avec les livrables réalisés.")
    table(
        doc,
        ["Semaine", "Axe principal", "Livrables ou résultats"],
        [
            ("1", "Compréhension du besoin et cadrage", "Analyse du pipeline vidéo IA, lecture des documents internes, identification des modules : casting, lieux, séquenceur, moteur."),
            ("2", "Identité et premières interfaces", "Proposition du nom LOOKO, idée des deux yeux, premières réflexions UX et structure frontend."),
            ("3", "Création de série", "Formulaire de création, décomposition d'histoire, validation avant persistance, organisation des scènes."),
            ("4", "Image et retouche", "Travail sur image de départ, image d'arrivée, édition photo, génération depuis zéro et cohérence visuelle."),
            ("5", "Vidéo et providers", "Sélection de l'outil génératif, préparation des prompts vidéo, tests Kling/Grok/Seedance, export de prompt."),
            ("6", "Logs, coûts et qualité", "Visualisation des logs, suivi des générations, analyse des erreurs, amélioration du workflow."),
            ("7", "Production réelle de contenus", "Création des images et vidéos de la télé-réalité, clips, vidéo entreprise, montage CapCut."),
            ("8", "Lancement et documentation", "Création des comptes sociaux, proposition de lancement, rapports internes, bilan et préparation du rapport de stage."),
        ],
        [0.8, 2.3, 3.4],
    )
    h2(doc, "3.7 Confidentialité et propriété intellectuelle")
    p(doc, "La convention rappelle les obligations de confidentialité et de réserve. Dans ce rapport, les extraits de code et d'architecture sont utilisés pour expliquer le travail technique sans divulguer de clés API, de secrets, d'identifiants sensibles ou de données personnelles inutiles. Les exemples de prompts et de workflows sont présentés comme des éléments pédagogiques permettant au jury de comprendre la démarche, sans compromettre les actifs internes de DEVADORY.")


def add_missions(doc):
    h1(doc, "4. Missions réalisées pendant le stage")
    p(doc, "Mes missions ont été à la fois techniques, fonctionnelles et créatives. La partie la plus importante pour ma formation en informatique concerne le développement frontend et l'intégration dans l'architecture applicative. Cependant, le projet LOOKO demandait aussi une compréhension du workflow de production vidéo, de la logique des prompts et de la manière dont les contenus seraient réellement publiés.")
    h2(doc, "4.1 Synthèse des livrables réalisés")
    p(doc, "Pour éviter un rapport trop général, j'ai choisi de relier les missions à des livrables concrets. Cela permet de montrer que le stage n'a pas été limité à de l'observation : il a produit des fonctionnalités, des documents, des contenus et des décisions produit.")
    table(
        doc,
        ["Domaine", "Livrables ou contributions"],
        [
            ("Application interne", "Frontend, style, création de série, édition image, export, logs, sélection des outils génératifs."),
            ("Architecture IA", "Structure des prompts, choix des providers, images de départ et d'arrivée, génération vidéo, export vers Grok."),
            ("Production créative", "Images de la télé-réalité, vidéos générées, clips, vidéo pour entreprise, montage dans CapCut."),
            ("Identité produit", "Proposition du nom LOOKO et de l'idée visuelle des deux yeux qui s'ouvrent et se ferment."),
            ("Déploiement social", "Création des comptes TikTok, YouTube, Instagram et Facebook, proposition de lancement des comptes."),
            ("Documentation", "Cahier des charges, guide opérationnel, rapport de test, pipeline IA, stratégie TikTok, présentation commerciale."),
        ],
        [1.8, 4.7],
    )
    p(doc, "Les missions doivent être comprises comme un ensemble cohérent : développement d'une plateforme, automatisation d'un pipeline IA, vérification par tests, puis utilisation réelle du pipeline pour produire des contenus publiables.")
    h2(doc, "4.2 Développement frontend et style de l'application")
    p(doc, "J'ai travaillé sur la partie frontend de LOOKO, c'est-à-dire les interfaces visibles et utilisées par l'utilisateur. Cela comprenait la structure des pages, l'organisation des composants, les formulaires, les boutons d'action, les zones de prévisualisation, les états de chargement, les messages d'erreur et les éléments de style.")
    p(doc, "L'objectif était de rendre compréhensible un processus complexe. Un utilisateur doit pouvoir créer une série, enrichir ses personnages, générer une image, corriger une scène, choisir un provider vidéo et exporter un prompt sans avoir besoin de comprendre tous les détails techniques sous-jacents.")
    h2(doc, "4.3 Création de série")
    p(doc, "J'ai contribué à la partie création de série. Cette fonctionnalité permet à l'utilisateur de saisir un titre, une histoire, un nombre cible de scènes et un mode de génération de dialogues. L'histoire peut ensuite être décomposée par l'IA, puis validée par l'utilisateur avant l'enregistrement en base de données.")
    p(doc, "Cette étape est importante car elle sépare le moment de génération IA du moment de persistance. Le système évite ainsi d'écrire en base des scènes non validées. L'utilisateur conserve un rôle de validation, ce qui réduit les erreurs et améliore la qualité des projets créés.")
    h2(doc, "4.4 Édition photo et génération depuis zéro")
    p(doc, "J'ai travaillé sur les usages liés à l'image : partir d'une image existante, l'éditer, ou repartir de zéro. Dans un workflow vidéo IA, l'image de départ est déterminante, car elle sert de point d'ancrage à la génération vidéo. Si l'image est mauvaise, incohérente ou trop éloignée de la scène, la vidéo finale le sera également.")
    p(doc, "La possibilité d'éditer une image ou de recommencer une génération donne donc à l'utilisateur une marge de correction. Elle transforme la génération IA en processus itératif plutôt qu'en opération unique.")
    h2(doc, "4.5 Export de prompts")
    p(doc, "Une contribution importante concerne la fonctionnalité d'export. LOOKO ne se limite pas à générer directement une vidéo depuis l'interface. La plateforme peut aussi préparer un prompt final, optimisé pour un outil externe comme Grok, puis permettre à l'utilisateur de le copier ou de l'exporter en fichier texte.")
    p(doc, "Cette fonctionnalité est stratégique : elle évite de rendre la plateforme dépendante d'un seul provider, facilite le debug, permet de comparer plusieurs outils et donne une liberté à l'utilisateur. Dans le rapport, cette partie est essentielle car elle montre que le projet ne se contente pas d'utiliser l'IA, mais met en place une couche d'orchestration et d'interopérabilité.")
    h2(doc, "4.6 Logs et suivi technique")
    p(doc, "J'ai également travaillé sur la partie logs, utile pour suivre les actions et les erreurs du pipeline. Dans un système intégrant plusieurs APIs externes, les logs sont indispensables : ils permettent de comprendre ce qui a été envoyé, quel provider a été utilisé, si une génération a échoué et pourquoi.")
    h2(doc, "4.7 Sélection de l'outil génératif")
    p(doc, "La plateforme devait permettre de choisir l'outil génératif le plus adapté. Les providers n'ont pas tous les mêmes capacités : certains acceptent une image d'arrivée, d'autres non ; certains prennent plusieurs images de référence ; certains fonctionnent mieux en anglais ; certains ont des coûts différents. J'ai donc participé à la mise en valeur de cette logique côté interface.")
    h2(doc, "4.8 Production de contenus et identité LOOKO")
    p(doc, "En plus du développement, j'ai participé à la création des images et vidéos de la télé-réalité conçue comme cas d'usage pilote. J'ai également réalisé des clips vidéo, préparé des vidéos pour une entreprise, monté des contenus dans CapCut et participé à la création des comptes TikTok, YouTube, Instagram et Facebook.")
    p(doc, "J'ai proposé le nom LOOKO et l'idée graphique des deux yeux qui s'ouvrent et se ferment. Cette contribution a donné au projet une identité plus forte, utilisable dans les présentations, les réseaux sociaux et les supports commerciaux.")


def add_architecture(doc):
    h1(doc, "5. Architecture technique et stack logicielle")
    p(doc, "LOOKO repose sur une architecture web moderne, organisée en monorepo. La stack combine un frontend riche, une logique serveur intégrée à Next.js, une base Supabase, des jobs asynchrones et plusieurs providers IA. Cette architecture permet d'avoir une interface fluide tout en conservant les appels sensibles côté serveur.")
    figure(
        doc,
        "output/documents/assets/architecture_global.png",
        "Figure 1 - Architecture globale de LOOKO : frontend, logique serveur, Supabase, jobs et providers IA.",
        width=6.4,
    )
    h2(doc, "5.1 Stack technique")
    table(
        doc,
        ["Couche", "Technologies", "Rôle"],
        [
            ("Frontend", "Next.js, React, TypeScript, Tailwind CSS, Radix/shadcn", "Pages, composants, formulaires, prévisualisations, interactions utilisateur."),
            ("Backend applicatif", "Server Actions, API routes Next.js, TypeScript", "Validation, orchestration métier, appels Supabase et providers."),
            ("Base de données", "Supabase / PostgreSQL", "Séries, épisodes, scènes, personnages, lieux, logs, crédits."),
            ("Authentification", "Supabase Auth", "Connexion utilisateur, contrôle d'accès, RLS."),
            ("Stockage", "Supabase Storage", "Images de référence, images générées, vidéos."),
            ("Jobs longs", "Inngest", "Animation vidéo, polling, commit ou refund des crédits."),
            ("IA texte", "Gemini via LiteLLM", "Décomposition de scénario, prompts, descriptions."),
            ("IA image", "Gemini / Nano Banana, OpenAI Image Editor", "Images de départ, images d'arrivée, édition image."),
            ("IA vidéo", "Kling, Grok Imagine, Seedance", "Animation image-to-video et génération de clips."),
            ("Versionnement", "GitLab", "Gestion du code source et suivi des itérations."),
        ],
        [1.35, 2.15, 3.0],
    )
    h2(doc, "5.2 Organisation du monorepo")
    p(doc, "Le dépôt est organisé autour d'une application principale située dans `apps/web`, d'une partie base de données dans `apps/database` et de packages partagés. Cette organisation facilite la séparation entre l'application web, les migrations Supabase et les configurations communes.")
    for item in [
        "`apps/web` : application Next.js principale.",
        "`apps/database/supabase/migrations` : migrations SQL de la base de données.",
        "`packages/typescript-config` : configuration TypeScript partagée.",
        "`docs` : documentation technique et guides internes.",
    ]:
        bullet(doc, item)
    h2(doc, "5.3 Modèle de données")
    p(doc, "Le modèle de données reflète la logique métier de LOOKO. Une série contient des épisodes ; un épisode contient des scènes ; une scène peut référencer des personnages et des lieux ; les générations vidéo sont historisées ; les crédits et logs sont stockés séparément.")
    figure(
        doc,
        "output/documents/assets/database_mcd.png",
        "Figure 2 - Schéma relationnel simplifié des principales tables du pipeline LOOKO.",
        width=6.4,
    )
    table(
        doc,
        ["Table", "Rôle fonctionnel"],
        [
            ("series", "Projet ou mini-série. Contient le titre, l'histoire et les métadonnées."),
            ("episodes", "Découpage d'une série en épisodes ordonnés."),
            ("scenes", "Unité principale de production : action, dialogue, images, vidéo, état."),
            ("characters", "Personnages récurrents, avec description et image de référence."),
            ("locations", "Lieux récurrents, utilisés pour conserver la cohérence des décors."),
            ("scene_video_generations", "Historique des rendus vidéo par scène."),
            ("credit_transactions", "Ledger de crédits : grant, hold, commit, refund, debit."),
            ("app_logs", "Logs techniques et applicatifs pour debug et supervision."),
        ],
        [1.8, 4.7],
    )
    h2(doc, "5.4 Séparation client / serveur")
    p(doc, "Les composants React gèrent l'affichage et les interactions, tandis que les opérations sensibles sont exécutées côté serveur : écriture en base, appels aux APIs IA, accès aux clés secrètes, transactions de crédits et logs. Cette séparation est importante pour la sécurité, car les clés API des providers ne doivent jamais être exposées dans le navigateur.")
    p(doc, "Les Server Actions permettent d'appeler des fonctions serveur depuis l'interface tout en conservant une validation des entrées. Elles sont utilisées pour créer un projet, mettre à jour une scène, générer une image, exporter un prompt ou lancer une animation.")
    h2(doc, "5.5 Orchestration asynchrone")
    p(doc, "La génération vidéo peut durer plusieurs dizaines de secondes, voire davantage. Elle ne doit donc pas bloquer l'interface. LOOKO utilise Inngest pour gérer ces opérations longues : une action serveur crée une demande, réserve les crédits, puis envoie un événement. Le worker Inngest appelle le provider vidéo, attend le résultat, sauvegarde le fichier et confirme ou rembourse les crédits selon l'issue.")
    callout(doc, "Architecture simplifiée", "Utilisateur -> Interface React -> Server Action -> Supabase / Inngest -> Provider IA -> Stockage -> Historique vidéo -> Interface utilisateur.")


def add_frontend(doc):
    h1(doc, "6. Développement frontend et expérience utilisateur")
    p(doc, "La partie frontend de LOOKO devait rendre utilisable un workflow complexe. Le défi principal était de masquer la complexité technique sans retirer le contrôle à l'utilisateur. L'interface devait donc être guidée, mais pas rigide.")
    h2(doc, "6.1 Création de série en deux phases")
    p(doc, "Le formulaire de création de projet suit une logique en deux phases. D'abord, l'utilisateur écrit une histoire et demande une décomposition par IA. Ensuite seulement, après prévisualisation et validation, le projet est enregistré en base. Ce choix réduit le risque d'avoir des données non validées dans la base.")
    p(doc, "La capture suivante montre l'interface réelle de LOOKO utilisée pendant le stage. On y retrouve les choix frontend que j'ai travaillés : un formulaire central, un champ histoire long, un réglage du nombre de scènes, un mode de dialogue automatique ou expert, puis une action principale très visible pour lancer la décomposition par l'IA.")
    figure(
        doc,
        "output/documents/assets/real_capture_creation_projet.png",
        "Figure 3 - Interface réelle de création de projet LOOKO : saisie de l'histoire, choix du nombre de scènes et mode dialogue.",
        width=6.4,
    )
    p(doc, "Le diagramme de séquence suivant complète la capture d'écran en montrant les échanges techniques derrière l'interface. Il met en évidence la différence entre une proposition générée par l'IA et l'enregistrement définitif du projet après validation humaine.")
    figure(
        doc,
        "output/documents/assets/sequence_creation_projet.png",
        "Figure 4 - Diagramme de séquence de création d'un projet LOOKO : saisie, décomposition IA, validation et persistance Supabase.",
        width=6.4,
    )
    code_block(
        doc,
        "Flux de création de projet côté frontend",
        "apps/web/src/app/(app-pages)/projects/_components/NewProjectForm.tsx",
        23,
        63,
        "Le commentaire décrit explicitement le workflow en deux phases.",
    )
    p(doc, "Le code montre que l'interface n'enregistre pas immédiatement les données. Elle attend que l'utilisateur valide le résultat de l'IA. C'est une bonne pratique d'UX et de robustesse : l'IA propose, l'humain valide.")
    code_block(
        doc,
        "Persistance du projet en base",
        "apps/web/src/data/user/projects.ts",
        293,
        392,
        "La Server Action insère la série, les personnages, les lieux, l'épisode et les scènes.",
    )
    h2(doc, "6.2 Catalogues de personnages et de lieux")
    p(doc, "Après la création du projet, LOOKO organise la série autour de catalogues réutilisables. Les personnages et les lieux ne sont pas de simples textes : chaque fiche contient une image, un nom, une description visuelle destinée à l'IA, des notes de contexte et une zone de génération permettant d'importer une référence ou de produire un nouveau visuel.")
    p(doc, "Cette organisation répond à un problème concret de production vidéo : une série courte ne peut pas changer de visage, de costume ou de décor à chaque scène. Les fiches servent donc de mémoire visuelle au projet et permettent de réutiliser les mêmes références dans plusieurs scènes.")
    figure(
        doc,
        "output/documents/assets/real_capture_personnages.png",
        "Figure 5 - Interface réelle du catalogue de personnages : fiche Sam, image de référence et génération de visuel.",
        width=6.4,
    )
    p(doc, "La même logique a été appliquée aux lieux. Dans l'exemple ci-dessous, la fiche InterieurVan contient une référence visuelle, une description exploitable par les modèles génératifs et des notes biographiques. Cette structure rend les prompts plus stables, car le décor peut être rappelé précisément au moment de générer les images ou les vidéos.")
    figure(
        doc,
        "output/documents/assets/real_capture_lieux.png",
        "Figure 6 - Interface réelle du catalogue de lieux : fiche InterieurVan, description IA et génération d'image.",
        width=6.4,
    )
    h2(doc, "6.3 Image de départ et image d'arrivée")
    p(doc, "J'ai travaillé sur la logique d'image de départ et d'image d'arrivée. L'image de départ fixe le premier état visuel de la scène. L'image d'arrivée sert de cible ou de continuité. Cette approche est importante pour contrôler la génération vidéo, car elle donne au provider une direction visuelle plus précise.")
    p(doc, "Les tests ont montré que l'image d'arrivée ne doit pas être générée à l'aveugle. Elle doit utiliser l'image de départ validée comme référence afin de rester cohérente avec le contexte spatial, les personnages et le cadrage.")
    h2(doc, "6.4 Choix du provider vidéo dans l'interface")
    p(doc, "L'interface propose un sélecteur de fournisseur vidéo. Le choix du provider n'est pas un simple paramètre esthétique : il influence les capacités disponibles, le coût, la durée, la résolution, la gestion de l'image d'arrivée et la compatibilité avec les références.")
    code_block(
        doc,
        "Sélection du provider vidéo dans l'interface",
        "apps/web/src/app/(app-pages)/projects/_components/SceneVideoPanel.tsx",
        660,
        715,
        "Le composant affiche les providers configurés, la résolution et la langue du dialogue.",
    )
    h2(doc, "6.5 Export Grok depuis l'interface")
    p(doc, "Une partie importante de l'interface est l'export Grok. L'utilisateur peut copier ou télécharger le prompt final. Cette fonctionnalité est utile lorsque l'on veut produire la vidéo hors de LOOKO, comparer le résultat dans Grok, ou contourner temporairement un problème d'intégration.")
    code_block(
        doc,
        "Export et copie du prompt Grok",
        "apps/web/src/app/(app-pages)/projects/_components/SceneVideoPanel.tsx",
        591,
        625,
        "Le prompt final peut être copié ou exporté en fichier texte.",
    )


def add_ai_pipeline(doc):
    h1(doc, "7. Pipeline IA, prompt engineering et production vidéo")
    p(doc, "Le pipeline IA de LOOKO repose sur une idée simple : chaque outil génératif doit être utilisé pour ce qu'il fait le mieux. L'image fixe, l'animation, le dialogue, la retouche et le montage ne relèvent pas des mêmes contraintes. La plateforme structure donc les données avant de les transmettre aux modèles.")
    h2(doc, "7.1 Workflow général")
    for item in [
        "Création ou saisie de l'idée de série.",
        "Décomposition de l'histoire en scènes.",
        "Création des personnages, lieux et descriptions visuelles.",
        "Écriture ou correction de l'action et du dialogue.",
        "Génération de l'image de départ.",
        "Génération de l'image d'arrivée ou sélection depuis une galerie.",
        "Adaptation du prompt selon le provider vidéo.",
        "Génération vidéo intégrée ou export du prompt.",
        "Montage final dans CapCut.",
        "Publication sur TikTok, YouTube Shorts, Instagram ou Facebook.",
    ]:
        numbered(doc, item)
    h2(doc, "7.2 Compilateur de scène")
    p(doc, "Un des éléments techniques les plus importants est le compilateur de scène. Son rôle est de transformer une scène écrite par l'utilisateur en représentation intermédiaire. Il détecte les mentions de personnages ou de lieux, les remplace par des références internes et produit des avertissements si une référence est absente ou sans image.")
    p(doc, "Cette logique est volontairement indépendante des providers. Le compilateur ne connaît pas Kling, Grok ou Seedance. Il produit une représentation neutre, puis un renderer adapte cette représentation au provider choisi.")
    code_block(
        doc,
        "Compilateur de scène provider-agnostic",
        "apps/web/src/app/(app-pages)/projects/_domain/scene-compiler/index.ts",
        1,
        17,
        "Le commentaire du fichier décrit le contrat de compilation.",
    )
    code_block(
        doc,
        "Résolution des références de personnages et lieux",
        "apps/web/src/app/(app-pages)/projects/_domain/scene-compiler/index.ts",
        29,
        76,
        "Les personnages et lieux sont aplatis dans un catalogue puis ordonnés par apparition.",
    )
    h2(doc, "7.3 Registry de providers IA")
    p(doc, "Le registry de providers centralise les outils disponibles. Cette architecture facilite l'ajout ou le remplacement d'un provider. Au lieu de disperser les appels aux APIs dans toute l'application, le code référence une interface commune.")
    code_block(
        doc,
        "Registry central des providers IA",
        "apps/web/src/app/(app-pages)/storyboards/_domain/ai-registry.ts",
        1,
        14,
        "Le commentaire explique l'objectif : un seul fichier pour changer les modèles.",
    )
    code_block(
        doc,
        "Providers vidéo disponibles",
        "apps/web/src/app/(app-pages)/storyboards/_domain/ai-registry.ts",
        45,
        60,
        "Kling, Grok Imagine et Seedance sont enregistrés dans la même structure.",
    )
    h2(doc, "7.4 Différences entre Kling, Grok et Seedance")
    p(doc, "Les providers vidéo ne se comportent pas de la même façon. Kling est puissant pour l'animation, mais il fonctionne mieux avec des prompts en anglais. Grok Imagine accepte plus facilement le français et permet un usage externe via export de prompt. Seedance représente une alternative intéressante selon les coûts, les délais et la qualité attendue.")
    table(
        doc,
        ["Provider", "Forces", "Contraintes"],
        [
            ("Kling", "Animation image-to-video avancée, mouvements caméra, rendu premium.", "Prompt anglais recommandé, coût plus élevé, contraintes de modération."),
            ("Grok Imagine", "Bon outil pour tester rapidement, export de prompt, multilinguisme plus souple.", "Pas d'image d'arrivée selon le code, sorties éphémères à sauvegarder."),
            ("Seedance", "Alternative vidéo rapide et intéressante pour réduire certains coûts.", "Contraintes spécifiques sur les modes image de référence et première/dernière image."),
            ("Nano Banana / Gemini", "Génération et édition d'images, utile pour les images clés.", "Peut manquer de précision sur certaines retouches fines selon les tests."),
        ],
        [1.4, 2.5, 2.6],
    )
    h2(doc, "7.5 Export Grok et interopérabilité")
    p(doc, "L'export Grok est un bon exemple d'interopérabilité. La plateforme construit le prompt final, le nettoie, limite sa taille, ajoute les instructions système et prépare un payload compatible. L'utilisateur peut ensuite copier ce prompt pour générer la vidéo ailleurs.")
    code_block(
        doc,
        "Construction du payload Grok",
        "apps/web/src/app/(app-pages)/storyboards/_domain/providers/grok-imagine-video-generator.ts",
        44,
        90,
        "La fonction prépare un prompt compatible avec l'API Grok Imagine.",
    )
    h2(doc, "7.6 Prompt engineering")
    p(doc, "Le prompt engineering dans LOOKO ne consiste pas uniquement à écrire une phrase descriptive. Il s'agit d'un travail structuré : identifier les personnages, remplacer les mentions par des références, simplifier le vocabulaire, choisir la langue, ajouter les contraintes de format, limiter les ambiguïtés caméra et adapter le résultat à chaque modèle.")
    p(doc, "Le guide opérationnel produit pendant le stage insiste sur deux points : le routage linguistique et la cohérence des personnages. Grok peut être utilisé plus facilement en français, tandis que Kling nécessite souvent une traduction anglaise. De plus, les personnages ne doivent pas être désignés seulement par leur prénom, car les modèles peuvent inventer un visage différent. Ils doivent être décrits par des caractéristiques visuelles stables.")
    callout(doc, "Principe de prompt engineering", "Un bon prompt vidéo ne décrit pas seulement une scène ; il transporte une identité visuelle, un cadrage, un mouvement, une temporalité, une intention narrative, une langue cible et des contraintes de sécurité algorithmique.")


def add_costs_logs(doc):
    h1(doc, "8. Coûts, crédits, exports et observabilité")
    h2(doc, "8.1 Pourquoi suivre les coûts ?")
    p(doc, "Les modèles génératifs vidéo coûtent beaucoup plus cher que les appels texte classiques. Une plateforme qui génère des vidéos doit donc suivre les coûts de manière précise. Sans cette couche, il devient difficile de proposer un modèle économique stable, d'éviter les abus ou de comprendre la rentabilité d'un contenu.")
    p(doc, "LOOKO utilise un système de crédits. Avant une génération payante, les crédits sont réservés. Si l'opération réussit, la réservation est validée. Si elle échoue, l'utilisateur est remboursé.")
    code_block(
        doc,
        "Service de ledger de crédits",
        "apps/web/src/lib/credits/credit-service.ts",
        1,
        26,
        "Le commentaire décrit le rôle unique du service de crédits.",
    )
    code_block(
        doc,
        "Réservation de crédits avant opération",
        "apps/web/src/lib/credits/credit-service.ts",
        82,
        137,
        "holdCredits vérifie le solde et crée une transaction de réservation.",
    )
    h2(doc, "8.2 Pricing des providers")
    p(doc, "Le fichier de pricing centralise les estimations de coût des modèles. Il ne s'agit pas d'une facturation client définitive, mais d'une base pour suivre les dépenses, afficher des estimations et piloter le modèle économique.")
    code_block(
        doc,
        "Table de pricing des modèles",
        "apps/web/src/lib/inngest/pricing.ts",
        1,
        49,
        "Les coûts sont regroupés dans une source de vérité unique.",
    )
    h2(doc, "8.3 Logs admin")
    p(doc, "La partie logs donne une visibilité sur le comportement de la plateforme. Elle permet de filtrer par niveau, source, utilisateur, scène ou trace technique. Dans un pipeline IA, cette observabilité est indispensable car les erreurs peuvent venir du prompt, du provider, de la modération, du réseau, du stockage ou du crédit.")
    code_block(
        doc,
        "API de consultation des logs admin",
        "apps/web/src/app/api/admin/logs/route.ts",
        1,
        55,
        "La route admin filtre et retourne les événements applicatifs.",
    )
    code_block(
        doc,
        "Interface live-tail des logs",
        "apps/web/src/app/(app-pages)/admin/logs/admin-logs-client.tsx",
        1,
        21,
        "Le composant est pensé comme un tail -f pour la table app_logs.",
    )
    h2(doc, "8.4 Export comme outil de debug")
    p(doc, "L'export de prompt est aussi un outil de debug. Lorsqu'une génération échoue dans l'application, l'utilisateur ou le développeur peut récupérer le prompt final, l'essayer directement dans Grok, puis comparer le résultat. Cela permet de savoir si le problème vient de l'intégration, du provider ou du prompt lui-même.")


def add_code_deep_dive(doc):
    h1(doc, "9. Analyse détaillée du code")
    p(doc, "Cette partie renforce l'analyse informatique du rapport. Elle ne se contente pas de montrer des extraits de code : elle explique le rôle de chaque bloc, les choix techniques réalisés, la logique métier associée et les limites possibles. L'objectif est de montrer que le stage a porté sur une vraie application logicielle, avec des composants frontend, des actions serveur, une base de données, des providers IA, un système de coûts et une observabilité.")
    p(doc, "Les extraits ne sont pas commentés ligne par ligne de manière artificielle : seuls les blocs qui portent une décision technique sont détaillés. Cette approche correspond mieux à un rapport universitaire, car elle met en avant la compréhension du code, les responsabilités des fonctions et les compromis d'architecture.")

    h2(doc, "9.1 Création de série côté frontend")
    p(doc, "Le composant `NewProjectForm` gère la création initiale d'une série. Il s'agit d'un composant client React, car il contient de l'état local, des interactions utilisateur, des notifications et une navigation après création. Son rôle est de transformer une idée écrite par l'utilisateur en un projet structuré.")
    code_block(
        doc,
        "Fonction de décomposition de l'histoire",
        "apps/web/src/app/(app-pages)/projects/_components/NewProjectForm.tsx",
        46,
        75,
        "Cette fonction déclenche l'appel IA, gère les erreurs et stocke la proposition dans l'état React.",
    )
    code_explanation(
        doc,
        [
            ("Validation", "les premières conditions bloquent les soumissions incomplètes avant tout appel IA, afin d'éviter un coût inutile et un résultat peu exploitable."),
            ("État React", "`isDecomposing` matérialise l'état de chargement côté interface : il permet de désactiver l'action, d'informer l'utilisateur et d'éviter les doubles requêtes."),
            ("Appel métier", "`geminiStoryDecomposer.decompose` reçoit le titre, l'histoire, le nombre de scènes et le mode dialogue ; la logique IA reste donc isolée derrière un service."),
            ("Résultat temporaire", "`setDecomposition(result)` garde la réponse en mémoire locale. La base de données n'est pas encore modifiée, ce qui confirme le choix d'un workflow en deux temps."),
            ("Gestion d'erreur", "le `catch` transforme l'exception technique en notification lisible, puis le `finally` remet l'interface dans un état normal."),
        ],
    )
    p(doc, "La fonction commence par valider les champs. Le titre est obligatoire et l'histoire doit contenir suffisamment de texte pour être exploitable par le modèle. Cette validation évite d'envoyer des requêtes inutiles à l'IA, ce qui est important car chaque appel peut avoir un coût.")
    p(doc, "La variable `isDecomposing` permet de gérer l'état de chargement. Elle sert à désactiver le bouton, afficher un spinner et éviter les doubles clics. C'est un détail d'UX, mais aussi une protection technique contre les appels multiples.")
    p(doc, "L'appel `geminiStoryDecomposer.decompose` envoie au serveur les informations nécessaires : titre, histoire, nombre cible de scènes et choix de génération automatique des dialogues. Le résultat n'est pas immédiatement sauvegardé. Il est stocké dans l'état `decomposition`, puis présenté à l'utilisateur pour validation.")
    p(doc, "Ce choix est important : l'IA reste une force de proposition, mais l'utilisateur conserve la décision finale. D'un point de vue logiciel, cela évite de polluer la base de données avec des scènes non vérifiées.")

    h2(doc, "9.2 Persistance du projet avec une Server Action")
    p(doc, "Après validation par l'utilisateur, la création réelle du projet est effectuée par `createProjectAction`. Cette fonction s'exécute côté serveur. Elle accède à Supabase, utilise l'utilisateur authentifié et insère plusieurs entités liées : la série, les personnages, les lieux, l'épisode et les scènes.")
    code_block(
        doc,
        "Création serveur du projet",
        "apps/web/src/data/user/projects.ts",
        293,
        392,
        "La Server Action transforme la proposition validée en lignes de base de données.",
    )
    code_explanation(
        doc,
        [
            ("Validation serveur", "l'action ne fait confiance ni au navigateur ni à l'IA : les données sont d'abord validées par un schéma avant insertion."),
            ("Sécurité utilisateur", "`ctx.userId` est propagé dans les lignes créées pour rattacher les données au bon propriétaire et préparer la Row Level Security."),
            ("Ordre de persistance", "la série est créée avant les entités dépendantes, car son identifiant sert de clé étrangère aux personnages, lieux, épisodes et scènes."),
            ("Relations", "les maps `charNameToId` et `locNameToId` convertissent les noms proposés par l'IA en identifiants de base de données, ce qui évite une structure fragile fondée uniquement sur du texte."),
            ("Cohérence narrative", "`order_index` conserve l'ordre des scènes produit par l'IA, indépendamment de l'ordre réel d'insertion SQL."),
        ],
    )
    p(doc, "Le schéma Zod `createProjectSchema` définit les données attendues : titre, histoire, scènes, personnages suggérés et lieux suggérés. Cette validation côté serveur est indispensable, car les données venant du navigateur ne doivent jamais être considérées comme fiables.")
    p(doc, "`authActionClient` injecte le contexte utilisateur. Grâce à `ctx.userId`, chaque ligne créée reçoit un `owner_id`. Cette colonne est importante pour les règles de sécurité Supabase et la Row Level Security : un utilisateur ne doit accéder qu'à ses propres projets.")
    p(doc, "La fonction insère d'abord la table `series`, qui représente le projet. Elle récupère ensuite l'identifiant généré par Supabase. Cet identifiant devient la clé de rattachement des personnages, lieux, épisodes et scènes.")
    p(doc, "Les personnages et lieux proposés par l'IA sont insérés ensuite. Le code construit des `Map` entre le nom et l'identifiant créé. Ces maps servent à relier les scènes aux lieux détectés. Ce mécanisme évite de manipuler uniquement des chaînes de caractères et prépare une structure relationnelle plus robuste.")
    p(doc, "La création d'un premier épisode par défaut permet d'avoir une hiérarchie claire : projet, épisode, scène. Même si la première version du projet ne contient qu'un épisode, cette structure rend l'application extensible vers des séries plus longues.")
    p(doc, "Les scènes sont insérées avec un `order_index`. Ce champ préserve l'ordre narratif proposé par l'IA. C'est un détail important : sans ordre explicite, une base de données ne garantit pas toujours l'ordre d'insertion, surtout lors d'inserts groupés.")
    p(doc, "Enfin, `revalidatePath` demande à Next.js de rafraîchir les pages concernées. Cela garantit que la liste des projets et la page du projet affichent les nouvelles données après la création.")
    callout(doc, "Limite technique", "La fonction réalise plusieurs insertions successives. Dans une version encore plus robuste, on pourrait encapsuler toute la création dans une transaction SQL ou une fonction RPC Supabase afin d'éviter un état partiel si une insertion échoue au milieu du processus.")

    h2(doc, "9.3 Compilateur de scène : transformer le texte en références exploitables")
    p(doc, "Le compilateur de scène est une partie très importante de l'architecture. Il reçoit une scène rédigée par l'utilisateur et le catalogue du projet. Son objectif est d'identifier les personnages et les lieux mentionnés, puis de produire une représentation intermédiaire indépendante des providers.")
    code_block(
        doc,
        "Construction du catalogue de références",
        "apps/web/src/app/(app-pages)/projects/_domain/scene-compiler/index.ts",
        29,
        76,
        "Le compilateur réunit personnages et lieux dans un catalogue commun.",
    )
    code_explanation(
        doc,
        [
            ("Normalisation", "les personnages et les lieux sont transformés dans un format commun afin que le reste de l'algorithme manipule des références homogènes."),
            ("Filtrage", "les labels vides sont supprimés pour éviter des expressions régulières invalides ou des correspondances accidentelles."),
            ("Tri par longueur", "les noms les plus longs sont testés en premier, ce qui évite qu'un nom court soit reconnu à l'intérieur d'un nom composé."),
            ("Position d'apparition", "`firstSeen` mémorise l'endroit où chaque référence apparaît pour produire ensuite une liste de références dans un ordre stable."),
        ],
    )
    p(doc, "Le code commence par créer un tableau `catalog` qui fusionne les personnages et les lieux. Chaque entrée possède un identifiant, un type, un label, une description et éventuellement une image de référence. Cette structure commune simplifie ensuite la recherche dans le texte.")
    p(doc, "Les entrées sont triées par longueur décroissante. Ce détail évite une erreur classique : si deux noms se ressemblent, par exemple `Anna` et `Anna Maria`, il faut détecter le nom le plus long en premier. Sinon, le système pourrait remplacer partiellement une mention et produire une référence incorrecte.")
    p(doc, "Le compilateur rassemble ensuite l'action, le plan d'action et le dialogue dans un texte commun. Il recherche la première apparition de chaque personnage ou lieu. Cela permet d'ordonner les références selon leur apparition réelle dans la scène, ce qui est utile lorsque le prompt final doit joindre des images dans un ordre déterministe.")
    code_block(
        doc,
        "Substitution des mentions par des tokens internes",
        "apps/web/src/app/(app-pages)/projects/_domain/scene-compiler/index.ts",
        78,
        127,
        "Les mentions sont remplacées par des tokens `{{ref:id}}` et les erreurs deviennent des warnings.",
    )
    code_explanation(
        doc,
        [
            ("Token interne", "`{{ref:id}}` remplace le nom visible par une référence stable qui pourra ensuite être rendue différemment selon Kling, Grok ou Seedance."),
            ("Respect Unicode", "la recherche utilise des frontières de mots compatibles avec les lettres accentuées et évite les faux positifs dans un autre mot."),
            ("Mentions orphelines", "les références non résolues deviennent des avertissements, ce qui signale le problème sans interrompre tout le workflow."),
            ("Indépendance provider", "le compilateur ne produit pas encore un prompt final ; il prépare une représentation neutre, plus facile à tester et à maintenir."),
        ],
    )
    p(doc, "La fonction `substitute` remplace les mentions comme `@Chloe` par un token interne. Ce token n'est pas encore spécifique à Kling ou Grok. Il représente simplement une référence résolue. Cette séparation évite de mélanger logique métier et logique provider.")
    p(doc, "Le compilateur détecte aussi les mentions non résolues. Si l'utilisateur écrit `@Marc` mais que Marc n'existe pas dans le catalogue, le système produit un warning. C'est préférable à une erreur bloquante : l'utilisateur peut continuer, mais il est averti qu'une référence doit être corrigée.")
    p(doc, "Le compilateur avertit également lorsqu'une référence existe mais n'a pas d'image. Dans LOOKO, une image de référence est essentielle pour maintenir la cohérence visuelle. Sans image, l'IA peut inventer un visage ou un décor différent.")
    p(doc, "Ce bloc met en évidence une logique d'ingénierie logicielle : fonction pure, séparation des responsabilités, gestion des erreurs non bloquantes, support Unicode et indépendance vis-à-vis des providers IA.")

    h2(doc, "9.4 Registry de providers : rendre l'IA interchangeable")
    p(doc, "Le fichier `ai-registry.ts` centralise les providers IA disponibles. C'est une approche importante car les outils génératifs évoluent vite. En isolant les providers dans un registry, l'application peut ajouter, remplacer ou désactiver un outil sans réécrire toute l'interface.")
    code_block(
        doc,
        "Déclaration des providers vidéo",
        "apps/web/src/app/(app-pages)/storyboards/_domain/ai-registry.ts",
        45,
        80,
        "Les providers vidéo sont enregistrés derrière une interface commune.",
    )
    code_explanation(
        doc,
        [
            ("Point d'entrée unique", "`videoProviders` regroupe tous les générateurs vidéo dans un objet typé, ce qui évite de disperser les imports dans l'application."),
            ("Compatibilité", "l'alias `kling` conserve la compatibilité avec les anciennes lignes stockées en base dans `scenes.video_provider`."),
            ("Typage", "`VideoProviderId` est déduit directement des clés de l'objet, ce qui réduit les erreurs lorsque l'on ajoute ou renomme un provider."),
            ("Configuration", "`DEFAULT_VIDEO_PROVIDER` permet de changer le provider par défaut par variable d'environnement sans modifier le code applicatif."),
        ],
    )
    p(doc, "Le code déclare plusieurs providers : `kling`, `kling-v3`, `kling-v3-omni`, `kling-v1-6`, `grok-imagine` et `seedance-2-fast`. Chaque provider implémente une interface commune de génération vidéo. Cette logique correspond au principe d'inversion des dépendances : le reste de l'application dépend d'une abstraction, pas d'une API particulière.")
    p(doc, "`DEFAULT_VIDEO_PROVIDER` permet de définir un provider par défaut via une variable d'environnement. Cela rend le déploiement plus flexible : en développement, on peut utiliser un provider moins coûteux ; en production, on peut choisir celui qui offre la meilleure qualité.")
    p(doc, "`getVideoProvider` récupère le provider à utiliser et lève une erreur si l'identifiant est inconnu. C'est une sécurité simple mais nécessaire pour éviter d'envoyer une génération à un provider inexistant.")
    code_block(
        doc,
        "Exposition sécurisée des providers au client",
        "apps/web/src/app/(app-pages)/storyboards/_domain/ai-registry.ts",
        113,
        132,
        "La fonction ne renvoie au client que les informations non sensibles.",
    )
    code_explanation(
        doc,
        [
            ("Filtrage", "`isConfigured` masque les providers dont les clés ou paramètres serveur ne sont pas disponibles."),
            ("Surface publique", "la fonction ne renvoie que `id`, `label` et `capabilities`, c'est-à-dire les informations nécessaires à l'interface."),
            ("Protection des secrets", "aucune clé API ni configuration privée n'est transmise au navigateur, ce qui respecte la séparation client/serveur."),
        ],
    )
    p(doc, "`listConfiguredVideoProviders` filtre les providers selon leur configuration. Si une clé API manque, le provider n'est pas proposé dans l'interface. L'utilisateur ne voit donc que les outils réellement disponibles.")
    p(doc, "La fonction renvoie uniquement l'identifiant, le label et les capacités. Elle n'expose jamais les clés API. C'est un point de sécurité important, car les secrets restent côté serveur.")

    h2(doc, "9.5 Picker vidéo : adapter l'interface aux capacités du provider")
    p(doc, "Le composant `SceneVideoPanel` utilise les providers configurés pour afficher un sélecteur. L'interface n'est donc pas figée. Elle dépend de la configuration serveur et des capacités déclarées par chaque provider.")
    code_block(
        doc,
        "Sélecteur de fournisseur vidéo",
        "apps/web/src/app/(app-pages)/projects/_components/SceneVideoPanel.tsx",
        646,
        715,
        "Le composant permet de choisir provider, résolution, langue et durée.",
    )
    code_explanation(
        doc,
        [
            ("Choix provider", "la liste des providers est générée depuis la configuration réelle, ce qui rend l'interface évolutive."),
            ("Réinitialisation", "quand le provider change, la résolution est remise à zéro pour éviter de conserver une option incompatible."),
            ("Affichage conditionnel", "le sélecteur de résolution n'apparaît que si le provider le supporte, ce qui réduit les erreurs utilisateur."),
            ("Langue persistée", "le choix français/anglais est enregistré avec `updateSceneAction`, car il influence la qualité du prompt vidéo selon l'outil choisi."),
            ("Prévention", "les contrôles sont désactivés pendant une soumission ou un polling, afin d'éviter les états concurrents dans l'interface."),
        ],
    )
    p(doc, "La liste `providers` est affichée dans une balise `select`. Lorsqu'un utilisateur change de provider, l'état `providerId` est mis à jour et la résolution est réinitialisée. Ce comportement évite de garder une résolution incompatible avec le nouveau provider.")
    p(doc, "La résolution n'est affichée que si `currentProvider?.supportsResolution` est vrai. Cela montre que l'interface s'adapte dynamiquement aux capacités. L'utilisateur ne voit pas des options qui n'ont pas de sens pour l'outil choisi.")
    p(doc, "Le sélecteur de langue permet de modifier la langue du dialogue et de persister ce choix via `updateSceneAction`. Cette fonctionnalité est liée aux contraintes de providers : Kling fonctionne mieux avec des prompts en anglais, tandis que Grok peut être plus souple avec le français.")
    p(doc, "Le bouton `Animer` est désactivé tant qu'aucune image de départ n'est disponible. Cette règle métier empêche de lancer une génération vidéo invalide. L'interface protège donc l'utilisateur et le système.")

    h2(doc, "9.6 Export Grok : construire un prompt réutilisable hors plateforme")
    p(doc, "L'export Grok est un élément très valorisable dans le rapport car il montre que LOOKO n'est pas seulement une interface fermée. La plateforme peut préparer un prompt complet, puis laisser l'utilisateur générer la vidéo ailleurs.")
    code_block(
        doc,
        "Construction d'un payload compatible Grok",
        "apps/web/src/app/(app-pages)/storyboards/_domain/providers/grok-imagine-video-generator.ts",
        60,
        90,
        "La fonction prépare le prompt final, le limite et construit le corps de requête.",
    )
    code_explanation(
        doc,
        [
            ("Entrée", "`motionPrompt` représente le prompt vidéo issu de la scène ; il est conservé en version originale pour pouvoir comparer avant/après."),
            ("Limite", "`GROK_PROMPT_LIMIT` protège l'appel contre un prompt trop long, puis `truncateAtSentence` coupe de préférence à une frontière lisible."),
            ("Instructions système", "les contraintes ajoutées à la fin du prompt encadrent le modèle : conserver la composition, éviter de nouveaux personnages et ne pas afficher de texte."),
            ("Payload", "le corps de requête contient seulement les champs supportés : modèle, prompt, image, durée bornée, ratio et résolution compatible."),
            ("Export", "la fonction renvoie à la fois le prompt original, le prompt final et le body, ce qui permet d'afficher ou d'exporter ce qui sera envoyé."),
        ],
    )
    p(doc, "La fonction `buildGrokPayloadPreview` reçoit le modèle, l'image de départ, le prompt de mouvement, la durée, le ratio, la résolution et le casting. Elle commence par travailler sur `motionPrompt`, qui représente le prompt final de la scène.")
    p(doc, "Le code applique une limite de taille avec `GROK_PROMPT_LIMIT`. Cette protection évite d'envoyer un prompt trop long à l'API. Au lieu de couper brutalement, la fonction utilise `truncateAtSentence`, ce qui permet de conserver un texte plus propre.")
    p(doc, "Les `SYSTEM_INSTRUCTIONS` sont ajoutées à la fin du prompt. Elles imposent des contraintes importantes : maintenir la composition de l'image de référence, éviter d'ajouter de nouveaux personnages et ne pas afficher de texte. Ces instructions réduisent les hallucinations et améliorent la cohérence.")
    p(doc, "Le corps de requête contient le modèle, le prompt et l'image de départ. La durée est limitée entre 1 et 15 secondes, ce qui correspond aux capacités de Grok. La résolution `1080p` est ignorée si elle n'est pas supportée. L'application adapte donc automatiquement les paramètres à l'API ciblée.")
    p(doc, "Grâce à cette logique, LOOKO peut être utilisé comme outil de préparation créative : l'utilisateur structure sa scène dans l'application, puis exporte le prompt final pour le tester dans Grok ou un autre environnement.")

    h2(doc, "9.7 Système de crédits : sécuriser les coûts des générations")
    p(doc, "La génération vidéo peut coûter cher. Le système de crédits est donc une partie importante de l'architecture. Il évite de lancer des opérations payantes sans vérifier le solde utilisateur et permet de rembourser automatiquement en cas d'échec.")
    code_block(
        doc,
        "Réservation de crédits avant une opération IA",
        "apps/web/src/lib/credits/credit-service.ts",
        100,
        137,
        "Le service calcule le coût, vérifie le solde et bloque l'opération si le solde est insuffisant.",
    )
    code_explanation(
        doc,
        [
            ("Conversion", "`usdToCredits` transforme le coût fournisseur en unité interne, ce qui rend les providers comparables malgré des tarifs différents."),
            ("Lecture du solde", "le service récupère le crédit disponible avant de lancer une opération potentiellement payante."),
            ("Blocage", "si le solde est insuffisant, une erreur métier spécifique est levée et un log détaillé est écrit pour le diagnostic."),
            ("Traçabilité", "le log conserve le provider, la scène, le shot, les crédits requis et disponibles, ce qui facilite l'analyse d'un refus."),
        ],
    )
    p(doc, "`holdCredits` commence par convertir le coût fournisseur en crédits via `usdToCredits`. Cette conversion permet d'avoir une unité interne commune, indépendamment du modèle ou du provider.")
    p(doc, "La fonction récupère ensuite le solde de l'utilisateur. Si le solde est insuffisant, elle écrit un log de type `credit.hold.insufficient` puis lève une `InsufficientCreditsError`. Cette erreur peut ensuite être transformée en message lisible côté interface.")
    p(doc, "Si le solde est suffisant, la fonction insère une transaction de type `hold` avec un montant négatif. Cela signifie que les crédits sont réservés avant l'appel au provider. Cette approche est plus sûre qu'un débit après coup, car elle évite qu'un utilisateur lance plus de générations que son solde ne le permet.")
    code_block(
        doc,
        "Validation d'un hold après succès",
        "apps/web/src/lib/credits/credit-service.ts",
        190,
        250,
        "commitHold ajoute un marqueur d'audit et ajuste éventuellement le coût réel.",
    )
    code_explanation(
        doc,
        [
            ("Lecture du hold", "la fonction relit la transaction de réservation pour connaître le montant déjà bloqué."),
            ("Commit", "une transaction de type `commit` est ajoutée avec un montant nul : elle ne redébite pas l'utilisateur, elle confirme l'opération."),
            ("Ajustement", "si le coût réel diffère de l'estimation, un delta est calculé pour produire soit un débit complémentaire, soit un remboursement."),
            ("Audit", "`parent_tx_id` relie le commit et l'ajustement au hold initial, ce qui rend le ledger explicable après coup."),
        ],
    )
    p(doc, "`commitHold` ne redébite pas l'utilisateur. Le débit a déjà eu lieu au moment du hold. La fonction ajoute un marqueur de validation, ce qui permet de conserver une trace claire dans le ledger.")
    p(doc, "Le paramètre `actual_usd_cost` permet d'ajuster le coût réel si le provider retourne une durée ou un coût différent de l'estimation initiale. Le code peut alors ajouter un petit débit complémentaire ou un remboursement partiel.")
    p(doc, "Une limite technique doit être notée : la vérification du solde et l'insertion se font en deux requêtes. Sous forte concurrence, une fonction SQL transactionnelle avec verrou serait plus robuste.")

    h2(doc, "9.8 Logs admin : comprendre ce qui se passe dans le pipeline")
    p(doc, "La génération IA peut échouer pour de nombreuses raisons : erreur provider, modération, clé API manquante, prompt invalide, fichier inaccessible, solde insuffisant ou timeout. La partie logs permet de diagnostiquer ces situations.")
    code_block(
        doc,
        "Route API des logs admin",
        "apps/web/src/app/api/admin/logs/route.ts",
        1,
        55,
        "La route vérifie le rôle admin et permet de filtrer les logs.",
    )
    code_explanation(
        doc,
        [
            ("Contrôle d'accès", "`isAdmin` bloque la route avec un statut 403 si l'utilisateur n'a pas les droits nécessaires."),
            ("Filtres", "les paramètres d'URL permettent de réduire la recherche à un niveau, une source, un utilisateur, une scène, un shot ou une trace."),
            ("Limitation", "le `limit` est plafonné pour éviter une réponse trop lourde et protéger l'API."),
            ("Lecture chronologique", "lorsqu'un `trace_id` est fourni, l'ordre peut être inversé pour lire une chaîne d'événements du début à la fin."),
        ],
    )
    p(doc, "La route commence par vérifier que l'utilisateur est admin. Sans cette protection, n'importe quel utilisateur pourrait consulter des informations sensibles comme les IDs de scènes, les providers utilisés ou les erreurs internes.")
    p(doc, "Les paramètres de requête permettent de filtrer les logs par niveau, source, utilisateur, scène, shot, trace ou date. Cette granularité est utile pour retrouver rapidement une génération précise.")
    p(doc, "La limite maximale est plafonnée. Cela évite de renvoyer trop de données d'un coup et protège l'API contre les requêtes trop lourdes.")
    code_block(
        doc,
        "Interface de consultation temps réel",
        "apps/web/src/app/(app-pages)/admin/logs/admin-logs-client.tsx",
        71,
        143,
        "Le composant récupère les logs, applique les filtres et met à jour la liste régulièrement.",
    )
    code_explanation(
        doc,
        [
            ("États de filtre", "le composant mémorise localement les filtres sélectionnés pour construire l'URL de requête."),
            ("Polling", "un `setInterval` relance la récupération toutes les trois secondes afin de produire un effet de suivi temps réel."),
            ("Incrémental", "`latestTsRef` évite de recharger tout l'historique après le premier chargement, ce qui réduit le trafic."),
            ("Déduplication", "les nouveaux logs sont filtrés par identifiant avant d'être ajoutés à la liste, afin d'éviter les doublons visuels."),
            ("Pause", "le mode pause empêche le rafraîchissement automatique lorsque l'utilisateur inspecte un événement précis."),
        ],
    )
    p(doc, "Côté frontend, le composant interroge `/api/admin/logs` toutes les trois secondes. Le bouton pause permet de figer l'affichage lorsqu'on inspecte une ligne. C'est une fonctionnalité simple, mais très utile dans un contexte de debug.")
    p(doc, "Le composant conserve aussi le timestamp le plus récent pour ne récupérer que les nouveaux logs après le premier chargement. Cela limite le volume de données transférées et rend l'interface plus efficace.")

    h2(doc, "9.9 Synthèse technique des blocs de code")
    p(doc, "Les blocs de code analysés montrent plusieurs compétences importantes pour un rapport de Licence Informatique : utilisation de React et d'états frontend, validation serveur, persistance en base, modélisation relationnelle, séparation client/serveur, intégration d'APIs externes, abstraction des providers, gestion de coûts, observabilité et debug.")
    table(
        doc,
        ["Compétence", "Preuve dans le code"],
        [
            ("Frontend React", "Composants client, états, formulaires, loaders, sélection de provider."),
            ("Backend TypeScript", "Server Actions, validation Zod, logique Supabase."),
            ("Base de données", "Insertion relationnelle série, épisode, scènes, personnages, lieux."),
            ("Architecture logicielle", "Compilateur de scène pur, registry de providers, séparation des responsabilités."),
            ("APIs IA", "Adaptation des prompts et payloads pour Grok, Kling, Gemini, Seedance."),
            ("Sécurité", "Rôle admin, non-exposition des clés API, owner_id, RLS."),
            ("Coûts", "Ledger de crédits, hold, commit, refund, pricing centralisé."),
            ("Debug", "Logs filtrables, trace_id, polling, interface live-tail."),
        ],
        [2.0, 4.5],
    )


def add_challenges(doc):
    h1(doc, "10. Tests, difficultés techniques et améliorations")
    p(doc, "Les tests réalisés pendant le stage ont permis d'identifier plusieurs limites techniques du séquenceur et du pipeline IA. Ces problèmes sont typiques des systèmes intégrant des modèles génératifs : ils ne sont pas toujours déterministes, ils peuvent perdre le contexte et ils réagissent fortement à la formulation des prompts.")
    h2(doc, "10.1 Déconnexion entre image de départ et image d'arrivée")
    p(doc, "Le premier problème concernait la génération de l'image d'arrivée. L'image de départ pouvait être correcte, mais l'image d'arrivée était parfois produite comme une image indépendante. Le résultat était incohérent : mauvais cadrage, mauvais contexte ou personnages mal placés.")
    p(doc, "L'amélioration proposée consistait à forcer la génération de l'image d'arrivée à utiliser l'image de départ validée comme référence. L'image d'arrivée devient alors une continuité narrative et spatiale, et non une nouvelle génération sans contexte.")
    h2(doc, "10.2 Dernier frame imposé entre deux scènes")
    p(doc, "Un autre problème était l'utilisation automatique du dernier frame d'une scène précédente comme image de départ de la scène suivante. En théorie, cela peut être utile pour une continuité directe. En pratique, une nouvelle scène peut commencer dans un autre lieu, avec un autre angle ou sur un autre personnage.")
    p(doc, "La solution proposée était une galerie de ressources : l'utilisateur peut sélectionner une image déjà générée, la modifier ou repartir de zéro. Cette approche respecte mieux la logique de réalisation.")
    h2(doc, "10.3 Benchmark Gemini contre ChatGPT pour la retouche")
    p(doc, "Lors des tests, certaines retouches demandées à Gemini/Nano Banana n'étaient pas suffisamment précises. Un exemple portait sur l'orientation des têtes de plusieurs personnes : la requête demandait un changement clair, mais le résultat ne modifiait pas réellement l'image. Un test équivalent avec ChatGPT a donné un résultat plus conforme.")
    p(doc, "Cette observation a conduit à proposer un test A/B technique entre les APIs d'édition d'image. L'enjeu n'était pas de choisir un outil par préférence, mais de mesurer objectivement le taux de réussite selon des cas d'usage : inpainting, modification d'orientation, correction de personnages, respect du décor.")
    h2(doc, "10.4 Perte de contexte dans les scènes avancées")
    p(doc, "À partir de plusieurs scènes, l'IA pouvait perdre le contexte : confusion entre personnages, environnement incorrect ou oubli de certaines références. Ce problème peut être lié à la fenêtre de contexte, au prompt trop long, ou à une description visuelle insuffisante.")
    p(doc, "La solution proposée consistait à réinjecter automatiquement un rappel de contexte à chaque requête avancée. Ce rappel doit rester simple, universel et structuré pour ne pas surcharger le modèle.")
    h2(doc, "10.5 Contraintes de modération")
    p(doc, "Les providers vidéo appliquent des règles de modération strictes. Certains mots ou scènes peuvent bloquer une génération, même lorsque l'intention n'est pas problématique. Le guide opérationnel recommande donc d'utiliser un vocabulaire simple, d'éviter les thèmes sensibles et d'adapter les prompts selon l'outil.")
    h2(doc, "10.6 Limites techniques observées dans le dépôt")
    p(doc, "Une vérification technique du dépôt a aussi montré l'importance d'un nettoyage final avant livraison : résolution des conflits Git, régénération des types Supabase, puis relance du typecheck et des tests. Cette remarque s'inscrit dans une logique professionnelle : un produit IA peut évoluer vite, mais le dépôt doit rester stable pour être maintenable.")


def add_content_strategy(doc):
    h1(doc, "11. Production de contenus et déploiement réseaux sociaux")
    p(doc, "Le projet LOOKO a été testé à travers une logique de série de télé-réalité générée par IA. Cette expérimentation a permis de valider le pipeline de bout en bout : casting, images, vidéos, montage et publication potentielle.")
    h2(doc, "11.1 Casting de la télé-réalité")
    p(doc, "Le casting a été défini avec plusieurs personnages principaux. Chaque personnage possède un rôle narratif, une description physique, un style vestimentaire et une fonction dramatique. Cette étape est importante car elle permet de construire une continuité et de donner au public des repères immédiats.")
    table(
        doc,
        ["Personnage", "Rôle narratif", "Utilité dans la série"],
        [
            ("Chloe", "Antagoniste / frimeuse", "Créer de la tension et représenter l'arrogance sociale."),
            ("Maya", "Protagoniste / douce", "Créer l'attachement du public et porter la sincérité."),
            ("Zoe", "Impulsive", "Créer des conflits rapides et du drama."),
            ("Sam", "Stratège", "Introduire manipulation, alliances et retournements."),
            ("Idriss", "Milliardaire incognito", "Porter le twist narratif et la révélation finale."),
            ("Malik", "Faux milliardaire", "Créer le piège social et la mise en scène."),
            ("Leo", "Présentateur", "Structurer le jeu et guider les épisodes."),
        ],
        [1.25, 1.8, 3.45],
    )
    h2(doc, "11.2 Montage CapCut")
    p(doc, "Après génération, les vidéos ne sont pas publiées brutes. Le montage dans CapCut permet d'ajouter le rythme final : cuts rapides, zooms, sous-titres, effets sonores, silences, transitions et adaptation au format vertical. Cette étape transforme les clips générés en contenus réellement exploitables pour TikTok ou Reels.")
    h2(doc, "11.3 Création des comptes sociaux")
    p(doc, "J'ai participé à la création des comptes TikTok, YouTube, Instagram et Facebook. Cette étape dépasse le cadre purement technique, mais elle était cohérente avec le projet : une plateforme de production vidéo doit être testée jusqu'à sa destination finale, c'est-à-dire la publication.")
    h2(doc, "11.4 Stratégie de lancement")
    p(doc, "La stratégie proposée reposait sur la séparation des audiences. Les documents de déploiement distinguent notamment un compte orienté Europe et un compte orienté Afrique, afin d'adapter les thèmes, les horaires, les références culturelles et la tonalité.")
    for item in [
        "Phase 1 : échauffement avec teasers courts.",
        "Phase 2 : lancement des mini-séries avec hooks forts.",
        "Phase 3 : A/B testing sur watchtime et rétention.",
        "Phase 4 : scaling des personnages ou concepts performants.",
    ]:
        bullet(doc, item)
    h2(doc, "11.5 Production de vidéos pour entreprise")
    p(doc, "Le stage a également inclus la création de clips et de vidéos pour une entreprise. Cette partie a permis de tester la transposition du pipeline à un usage B2B : produire du contenu rapide, visuel et adaptable, avec un coût potentiellement inférieur à une production vidéo classique.")


def add_bilan_conclusion(doc):
    h1(doc, "12. Bilan personnel")
    p(doc, "Ce stage m'a permis de travailler sur un projet transversal qui mobilise plusieurs compétences de la Licence Informatique : développement frontend, structuration de composants, appels serveur, bases de données, APIs, logique asynchrone, tests, versionnement GitLab et compréhension d'une architecture complète.")
    p(doc, "J'ai aussi découvert des contraintes spécifiques aux projets IA. La réussite d'un outil génératif ne dépend pas seulement du modèle utilisé. Elle dépend aussi de la qualité des données d'entrée, de la structure des prompts, de la cohérence des références, de l'observabilité, de la gestion des erreurs et du coût des appels.")
    p(doc, "Sur le plan personnel, le projet m'a appris à passer d'une idée créative à une fonctionnalité concrète. Proposer le nom LOOKO, travailler sur l'identité visuelle, créer des contenus et participer à la stratégie de lancement m'a permis de comprendre qu'un développeur peut aussi contribuer à la définition produit.")
    p(doc, "Cette expérience constitue également une transition logique vers la suite de mon parcours. En travaillant sur une application full-stack intégrant authentification, rôles, stockage, providers externes, logs, coûts et données sensibles, j'ai été confronté à des problématiques qui dépassent le simple développement d'interface. Ces sujets rejoignent directement les enjeux de conception de systèmes, de sécurité applicative et de maîtrise des flux de données.")
    h2(doc, "12.1 Compétences renforcées")
    for item in [
        "Développement React/Next.js avec composants réutilisables.",
        "Utilisation de TypeScript dans une application réelle.",
        "Compréhension d'une architecture Supabase/PostgreSQL.",
        "Structuration d'un workflow IA multi-providers.",
        "Prompt engineering appliqué à la vidéo.",
        "Analyse de bugs fonctionnels et propositions d'amélioration.",
        "Production de contenus et adaptation aux contraintes réseaux sociaux.",
    ]:
        bullet(doc, item)
    h1(doc, "13. Conclusion")
    p(doc, "Mon stage chez DEVADORY m'a permis de participer à la conception et à l'amélioration de LOOKO, une plateforme interne de production vidéo par intelligence artificielle. Le projet combine des enjeux techniques solides : architecture web, base de données, providers IA, jobs asynchrones, crédits, logs, export de prompts et interface utilisateur.")
    p(doc, "Mes contributions ont porté sur le frontend, le style, la création de série, l'édition d'images, l'export de prompts, les logs, la sélection de l'outil génératif, la structure des prompts, les images de départ et d'arrivée, la création d'images et de vidéos, ainsi que le montage et la préparation du lancement social media.")
    p(doc, "Ce stage a renforcé ma compréhension du développement logiciel professionnel. Il m'a aussi montré que les projets IA demandent une rigueur particulière : il faut non seulement intégrer des modèles, mais aussi encadrer leurs usages, contrôler les coûts, sécuriser les données, observer les erreurs et construire une expérience utilisateur claire.")
    p(doc, "À court terme, cette expérience me prépare particulièrement à mon entrée en Master Conception de Systèmes et Cybersécurité à l'UPEC. LOOKO m'a donné un premier terrain concret pour comprendre comment concevoir un système complet, penser les interactions entre frontend, backend, base de données et services externes, et garder une vigilance sur la sécurité : protection des clés API, séparation client/serveur, contrôle des accès, journalisation et confidentialité. Ce stage confirme donc mon intérêt pour des projets où la conception logicielle et la sécurité doivent être pensées ensemble dès le départ.")
    callout(doc, "Conclusion synthétique", "LOOKO m'a permis de travailler sur un produit complet : une application web, un pipeline IA, une identité de marque et une chaîne de production de contenus. C'est cette combinaison qui fait la richesse technique et professionnelle du stage.")


def add_academic_back_matter(doc):
    h1(doc, "14. Bibliographie / Webographie")
    p(doc, "Cette webographie regroupe les documentations techniques officielles consultées ou mobilisées pour comprendre les technologies utilisées dans LOOKO. Elle ne remplace pas l'analyse du code réalisée dans le rapport ; elle sert à montrer les références professionnelles sur lesquelles s'appuie un projet informatique moderne.")
    p(doc, "Date de consultation des sources en ligne : 20 juin 2026.", italic=True, color=MUTED)
    table(
        doc,
        ["Technologie / outil", "Documentation officielle", "Utilisation dans le stage"],
        [
            ("React", "https://react.dev/learn", "Construction d'interfaces à base de composants, gestion des états et logique d'affichage."),
            ("TypeScript", "https://www.typescriptlang.org/docs/\nhandbook/intro.html", "Typage du code applicatif, meilleure maintenabilité et réduction des erreurs."),
            ("Next.js", "https://nextjs.org/docs", "Framework web utilisé pour organiser les pages, composants, actions serveur et routes API."),
            ("Supabase", "https://supabase.com/docs/guides/\ndatabase/overview", "Base PostgreSQL, Auth, Storage, politiques RLS et gestion des données du pipeline."),
            ("Inngest", "https://www.inngest.com/docs", "Orchestration des tâches longues, jobs asynchrones, retry et suivi des générations vidéo."),
            ("LiteLLM", "https://docs.litellm.ai/docs/", "Gateway LLM, routage de modèles et suivi des appels aux providers texte."),
            ("Gemini API", "https://ai.google.dev/gemini-api/docs", "Compréhension des appels aux modèles Gemini pour génération, analyse ou enrichissement."),
            ("xAI / Grok API", "https://docs.x.ai/overview", "Export et compatibilité des prompts pour génération externe avec Grok Imagine."),
            ("KlingAI Open Platform", "https://app.klingai.com/global/dev/\ndocument-api/quickStart/productIntroduction/overview", "Documentation du provider vidéo utilisé pour l'animation image-to-video."),
            ("GitLab CI/CD", "https://docs.gitlab.com/ci/", "Versionnement, logique de dépôt professionnel et compréhension des pipelines de livraison."),
            ("CapCut", "https://www.capcut.com/help", "Montage final, sous-titres, exports verticaux et préparation des contenus social media."),
        ],
        [1.35, 2.35, 2.8],
    )
    callout(
        doc,
        "Remarque sur les sources",
        "Les sources listées ici sont des documentations techniques officielles. Les documents internes produits pour DEVADORY restent mentionnés dans les annexes techniques, car ils décrivent le cahier des charges, le pipeline et les tests propres à LOOKO.",
    )

    h1(doc, "15. Glossaire")
    p(doc, "Ce glossaire définit les termes techniques les plus importants du rapport afin de rendre la lecture plus claire, y compris pour un lecteur qui ne serait pas spécialiste de l'IA générative ou des architectures web modernes.")
    table(
        doc,
        ["Terme", "Définition dans le contexte du rapport"],
        [
            ("Monorepo", "Dépôt Git unique regroupant plusieurs parties d'un même système, par exemple application web, packages partagés, configuration et scripts."),
            ("Prompt engineering", "Méthode consistant à structurer précisément les instructions envoyées à un modèle d'IA pour obtenir un résultat plus contrôlé, cohérent et réutilisable."),
            ("RLS (Row Level Security)", "Mécanisme PostgreSQL permettant de limiter l'accès aux lignes d'une table selon l'utilisateur, le rôle ou une politique de sécurité."),
            ("Webhook", "Point d'entrée HTTP appelé automatiquement par un service externe pour notifier une application qu'un événement vient de se produire."),
            ("Inpainting", "Technique d'édition d'image où l'on modifie ou remplace une zone précise d'une image tout en essayant de conserver la cohérence du reste de la scène."),
            ("Ledger", "Journal comptable interne qui enregistre les mouvements de crédits : réservation, consommation, remboursement et ajustement."),
            ("Provider IA", "Service externe ou modèle utilisé pour une tâche générative : image, vidéo, texte, retouche ou analyse."),
            ("Server Action", "Fonction exécutée côté serveur depuis l'application web, utile pour protéger les clés API et centraliser les opérations sensibles."),
            ("Job asynchrone", "Traitement lancé en arrière-plan, souvent long, qui ne bloque pas l'interface utilisateur pendant son exécution."),
            ("Image-to-video", "Processus de génération vidéo qui prend une image comme référence de départ pour produire une animation ou un plan court."),
            ("Trace ID", "Identifiant technique associé à une opération afin de retrouver plus facilement ses logs, erreurs et métadonnées."),
        ],
        [1.7, 4.8],
    )


def add_appendices(doc):
    h1(doc, "Annexes techniques")
    h2(doc, "Annexe A - Documents produits ou exploités")
    table(
        doc,
        ["Document", "Apport dans le rapport"],
        [
            ("LOOKO_Cahier_des_charges.pdf", "Architecture fonctionnelle : casting, lieux, séquenceur, moteur d'exécution."),
            ("Pipeline-de-production-nouvelle-generation-pour-des-videos-virales.pdf", "Vision globale du pipeline vidéo IA et de la livraison CapCut."),
            ("Le-Pipeline-TikTok-par-IA.pdf", "Workflow Gemini, Grok, Kling, CapCut et stratégie de hook."),
            ("Guide Opérationnel.pdf", "Routage linguistique, cohérence des personnages, modération."),
            ("Rapport de Test.pdf", "Bugs et pistes d'amélioration du séquenceur."),
            ("Casting.pdf", "Personnages et descriptions visuelles de la télé-réalité."),
            ("deploiement_tiktok.pdf", "Stratégie de publication, comptes, cadence, régions."),
            ("presentation (1).pdf", "Positionnement commercial B2B de LOOKO."),
            ("scan_20260615_091410 (1).pdf", "Convention de stage : dates, thème officiel, missions confiées, compétences visées, encadrement."),
        ],
        [2.6, 3.9],
    )
    h2(doc, "Annexe B - APIs et providers")
    table(
        doc,
        ["API / outil", "Utilisation dans LOOKO"],
        [
            ("Gemini / Nano Banana", "Décomposition, génération d'images, édition d'images, enrichissement."),
            ("Kling", "Animation image-to-video et rendu premium."),
            ("Grok Imagine", "Génération vidéo, export de prompt, tests externes."),
            ("Seedance", "Alternative vidéo selon coût et qualité."),
            ("Supabase", "Base PostgreSQL, Auth, Storage, RLS."),
            ("LiteLLM", "Gateway LLM et suivi des coûts texte."),
            ("Inngest", "Orchestration des tâches longues."),
            ("CapCut", "Montage final, sous-titres, effets et export social media."),
        ],
        [2.0, 4.5],
    )
    h2(doc, "Annexe C - Extraits de code complets")
    p(doc, "Le corps du rapport présente des passages de code sélectionnés afin de conserver une lecture fluide. Les versions détaillées utilisées comme preuves techniques sont regroupées ici pour montrer le fonctionnement réel sans alourdir les sections principales.")
    for entry in CODE_APPENDIX:
        appendix_code_block(doc, entry)

    h2(doc, "Annexe D - Améliorations futures proposées")
    for item in [
        "Résoudre les conflits Git restants et stabiliser la branche principale.",
        "Régénérer les types Supabase après migrations.",
        "Ajouter des tests end-to-end sur le workflow création -> image -> vidéo -> export.",
        "Comparer objectivement les providers image sur un benchmark de retouche.",
        "Améliorer la galerie d'images pour choisir plus finement les frames de départ.",
        "Automatiser davantage l'export de sous-titres et de fiches SFX.",
        "Ajouter un tableau de bord de coût par projet et par épisode.",
    ]:
        bullet(doc, item)


def build():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CODE_APPENDIX.clear()
    generate_report_assets()
    doc = Document()
    configure_styles(doc)
    enable_update_fields_on_open(doc)
    add_footer(doc)
    add_cover(doc)
    add_front_matter(doc)
    add_company_section(doc)
    doc.add_page_break()
    add_project_context(doc)
    doc.add_page_break()
    add_missions(doc)
    doc.add_page_break()
    add_architecture(doc)
    doc.add_page_break()
    add_frontend(doc)
    doc.add_page_break()
    add_ai_pipeline(doc)
    doc.add_page_break()
    add_costs_logs(doc)
    doc.add_page_break()
    add_code_deep_dive(doc)
    doc.add_page_break()
    add_challenges(doc)
    doc.add_page_break()
    add_content_strategy(doc)
    doc.add_page_break()
    add_bilan_conclusion(doc)
    doc.add_page_break()
    add_academic_back_matter(doc)
    doc.add_page_break()
    add_appendices(doc)
    doc.save(OUT_DOCX)
    print(OUT_DOCX)


if __name__ == "__main__":
    build()
