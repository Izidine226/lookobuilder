from __future__ import annotations

from pathlib import Path
from shutil import copyfile
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / "output" / "documents" / "assets"

BLUE = (46, 116, 181)
DARK = (31, 77, 120)
INK = (20, 30, 40)
MUTED = (95, 103, 112)
BG = (248, 250, 252)
PANEL = (255, 255, 255)
LINE = (203, 213, 225)
LIGHT_BLUE = (232, 238, 245)
GREEN = (28, 125, 96)
ORANGE = (212, 121, 42)
PURPLE = (112, 87, 191)
RED = (184, 72, 72)

REAL_SCREENSHOTS = {
    "real_capture_creation_projet.png": Path("C:/Users/nebie/Downloads/Capture d'écran 2026-06-19 133103.png"),
    "real_capture_personnages.png": Path("C:/Users/nebie/Downloads/Capture d'écran 2026-06-19 133522.png"),
    "real_capture_lieux.png": Path("C:/Users/nebie/Downloads/Capture d'écran 2026-06-19 133555.png"),
}

LEGACY_SYNTHETIC_SCREENSHOTS = [
    "capture_creation_serie.png",
    "capture_editeur_scene.png",
    "capture_video_export.png",
]


def font(size: int, bold: bool = False):
    candidates = [
        r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf" if bold else r"C:\Windows\Fonts\segoeui.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def text_size(draw: ImageDraw.ImageDraw, text: str, fnt) -> tuple[int, int]:
    box = draw.textbbox((0, 0), text, font=fnt)
    return box[2] - box[0], box[3] - box[1]


def wrap_text(draw: ImageDraw.ImageDraw, text: str, fnt, width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        trial = f"{current} {word}".strip()
        if text_size(draw, trial, fnt)[0] <= width or not current:
            current = trial
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def rounded(draw, xy, radius=20, fill=PANEL, outline=LINE, width=2):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def centered_text(draw, xy, text, fnt, fill=INK):
    x1, y1, x2, y2 = xy
    w, h = text_size(draw, text, fnt)
    draw.text((x1 + (x2 - x1 - w) / 2, y1 + (y2 - y1 - h) / 2), text, font=fnt, fill=fill)


def box(draw, xy, title, subtitle="", fill=PANEL, outline=LINE, accent=BLUE):
    rounded(draw, xy, radius=24, fill=fill, outline=outline, width=2)
    x1, y1, x2, _ = xy
    draw.rounded_rectangle((x1, y1, x1 + 12, y1 + 84), radius=6, fill=accent)
    draw.text((x1 + 28, y1 + 18), title, font=font(28, True), fill=INK)
    if subtitle:
        lines = wrap_text(draw, subtitle, font(18), x2 - x1 - 56)
        y = y1 + 54
        for line in lines[:3]:
            draw.text((x1 + 28, y), line, font=font(18), fill=MUTED)
            y += 25


def arrow(draw, start, end, fill=DARK, width=5):
    draw.line((start, end), fill=fill, width=width)
    x1, y1 = start
    x2, y2 = end
    if abs(x2 - x1) >= abs(y2 - y1):
        sign = 1 if x2 > x1 else -1
        pts = [(x2, y2), (x2 - sign * 18, y2 - 10), (x2 - sign * 18, y2 + 10)]
    else:
        sign = 1 if y2 > y1 else -1
        pts = [(x2, y2), (x2 - 10, y2 - sign * 18), (x2 + 10, y2 - sign * 18)]
    draw.polygon(pts, fill=fill)


def save_logo_assets():
    ASSET_DIR.mkdir(parents=True, exist_ok=True)

    # UTJJ logo extracted from the signed convention scan: enough for an academic cover.
    src = ROOT / "tmp" / "pdfs" / "convention_pages" / "page_1.png"
    dst = ASSET_DIR / "utjj_logo.png"
    if src.exists():
        im = Image.open(src).convert("RGB")
        crop = im.crop((65, 135, 590, 315))
        crop.save(dst)

    devadory = ASSET_DIR / "devadory_logo.png"
    try:
        req = Request(
            "https://devadory.com/wp-content/uploads/2025/07/Devadory-all_noir-e1706877474819.png",
            headers={"User-Agent": "Mozilla/5.0"},
        )
        data = urlopen(req, timeout=20).read()
        devadory.write_bytes(data)
    except Exception:
        im = Image.new("RGBA", (760, 180), (255, 255, 255, 0))
        d = ImageDraw.Draw(im)
        d.text((20, 50), "DEVADORY", font=font(76, True), fill=(24, 24, 36))
        d.text((24, 128), "produits tech - SaaS - IA", font=font(24), fill=MUTED)
        im.save(devadory)


def architecture_diagram():
    im = Image.new("RGB", (1800, 1050), BG)
    d = ImageDraw.Draw(im)
    d.text((80, 55), "Architecture globale de LOOKO", font=font(44, True), fill=INK)
    d.text((82, 112), "Flux simplifié entre interface, logique serveur, données et providers IA", font=font(24), fill=MUTED)

    boxes = {
        "ui": (90, 235, 445, 410, "Frontend Next.js / React", "Création de série, éditeur de scène, images, vidéo, export Grok", BLUE),
        "server": (575, 235, 930, 410, "Server Actions / API routes", "Validation Zod, logique métier, sécurité côté serveur", DARK),
        "jobs": (575, 535, 930, 710, "Jobs asynchrones Inngest", "Génération vidéo, polling, retry, commit/refund crédits", PURPLE),
        "db": (1060, 120, 1455, 295, "Supabase PostgreSQL", "series, episodes, scenes, characters, locations, logs", GREEN),
        "storage": (1060, 355, 1455, 530, "Supabase Storage", "Images de référence, frames, vidéos générées", GREEN),
        "ai": (1060, 590, 1455, 820, "Providers IA", "Gemini/Nano Banana, Kling, Grok Imagine, Seedance", ORANGE),
        "admin": (90, 585, 445, 760, "Logs & crédits", "app_logs, llm_usage, credit_transactions, dashboard admin", RED),
    }
    for x1, y1, x2, y2, title, subtitle, accent in boxes.values():
        box(d, (x1, y1, x2, y2), title, subtitle, accent=accent)

    arrow(d, (445, 322), (575, 322))
    arrow(d, (930, 275), (1060, 205))
    arrow(d, (930, 365), (1060, 440))
    arrow(d, (755, 410), (755, 535))
    arrow(d, (930, 625), (1060, 705))
    arrow(d, (575, 625), (445, 680))
    arrow(d, (1060, 760), (930, 680))

    d.text((85, 925), "Principe clé : les clés API et les appels sensibles restent côté serveur ; le frontend reçoit seulement les états utiles.", font=font(24, True), fill=DARK)
    im.save(ASSET_DIR / "architecture_global.png")


def database_diagram():
    im = Image.new("RGB", (1800, 1200), BG)
    d = ImageDraw.Draw(im)
    d.text((80, 55), "Schéma relationnel simplifié", font=font(44, True), fill=INK)
    d.text((82, 112), "Tables principales utilisées par le workflow série -> scène -> génération", font=font(24), fill=MUTED)

    tables = [
        ("series", ["id", "owner_id", "title", "story", "style_id"], 100, 210, BLUE),
        ("episodes", ["id", "series_id", "title", "order_index"], 520, 210, BLUE),
        ("scenes", ["id", "episode_id", "title", "script", "action", "video_language"], 940, 210, BLUE),
        ("characters", ["id", "series_id", "name", "description", "reference_image"], 100, 560, GREEN),
        ("locations", ["id", "series_id", "name", "description", "reference_image"], 520, 560, GREEN),
        ("scene_video_generations", ["id", "scene_id", "provider", "status", "output_url"], 940, 560, ORANGE),
        ("app_logs", ["id", "user_id", "source", "level", "metadata"], 1360, 210, RED),
        ("credit_transactions", ["id", "user_id", "type", "amount", "metadata"], 1360, 560, PURPLE),
        ("llm_usage", ["id", "user_id", "model", "cost_usd", "created_at"], 940, 910, DARK),
    ]

    def table_card(name, cols, x, y, accent):
        rounded(d, (x, y, x + 340, y + 235), radius=20, fill=PANEL, outline=LINE, width=2)
        d.rounded_rectangle((x, y, x + 340, y + 54), radius=20, fill=accent)
        d.text((x + 22, y + 14), name, font=font(24, True), fill=(255, 255, 255))
        yy = y + 72
        for col in cols:
            d.text((x + 24, yy), col, font=font(19), fill=INK)
            yy += 29

    for item in tables:
        table_card(*item)

    arrow(d, (440, 325), (520, 325), width=4)
    d.text((456, 294), "1,n", font=font(18, True), fill=MUTED)
    arrow(d, (860, 325), (940, 325), width=4)
    d.text((876, 294), "1,n", font=font(18, True), fill=MUTED)
    arrow(d, (270, 445), (270, 560), width=4)
    d.text((285, 498), "1,n", font=font(18, True), fill=MUTED)
    arrow(d, (690, 445), (690, 560), width=4)
    d.text((705, 498), "1,n", font=font(18, True), fill=MUTED)
    arrow(d, (1110, 445), (1110, 560), width=4)
    d.text((1125, 498), "1,n", font=font(18, True), fill=MUTED)
    arrow(d, (1280, 325), (1360, 325), width=4)
    arrow(d, (1280, 685), (1360, 685), width=4)
    arrow(d, (1110, 795), (1110, 910), width=4)

    d.text((85, 1135), "Lecture : une série contient des épisodes, un épisode contient des scènes, et chaque scène peut produire plusieurs générations vidéo et logs.", font=font(24, True), fill=DARK)
    im.save(ASSET_DIR / "database_mcd.png")


def dashed_line(draw, start, end, fill=LINE, width=3, dash=14, gap=10):
    x1, y1 = start
    x2, y2 = end
    if x1 == x2:
        y = y1
        direction = 1 if y2 >= y1 else -1
        while (y <= y2 if direction > 0 else y >= y2):
            y_end = y + direction * dash
            y_end = min(y_end, y2) if direction > 0 else max(y_end, y2)
            draw.line((x1, y, x2, y_end), fill=fill, width=width)
            y += direction * (dash + gap)
        return

    x = x1
    direction = 1 if x2 >= x1 else -1
    while (x <= x2 if direction > 0 else x >= x2):
        x_end = x + direction * dash
        x_end = min(x_end, x2) if direction > 0 else max(x_end, x2)
        draw.line((x, y1, x_end, y2), fill=fill, width=width)
        x += direction * (dash + gap)


def sequence_arrow(draw, x1, x2, y, label, color=DARK, dashed=False):
    if dashed:
        dashed_line(draw, (x1, y), (x2, y), fill=color, width=4, dash=18, gap=10)
        sign = 1 if x2 > x1 else -1
        draw.polygon([(x2, y), (x2 - sign * 18, y - 10), (x2 - sign * 18, y + 10)], fill=color)
    else:
        arrow(draw, (x1, y), (x2, y), fill=color, width=4)

    label_font = font(19, True)
    lines = wrap_text(draw, label, label_font, max(180, abs(x2 - x1) - 42))
    text_h = len(lines) * 25
    max_w = max(text_size(draw, line, label_font)[0] for line in lines)
    mid = (x1 + x2) / 2
    y_text = y - text_h - 12
    draw.rounded_rectangle(
        (mid - max_w / 2 - 14, y_text - 8, mid + max_w / 2 + 14, y_text + text_h + 4),
        radius=10,
        fill=BG,
    )
    yy = y_text
    for line in lines:
        w, _ = text_size(draw, line, label_font)
        draw.text((mid - w / 2, yy), line, font=label_font, fill=INK)
        yy += 25


def sequence_project_creation_diagram():
    im = Image.new("RGB", (1800, 1200), BG)
    d = ImageDraw.Draw(im)
    d.text((80, 55), "Diagramme de s\u00e9quence - Cr\u00e9ation d'un projet LOOKO", font=font(42, True), fill=INK)
    d.text((82, 112), "S\u00e9paration entre saisie frontend, proposition IA, validation humaine et persistance en base", font=font(24), fill=MUTED)

    participants = [
        ("Utilisateur", 170, BLUE),
        ("Frontend React\nNewProjectForm", 500, DARK),
        ("Server Actions\nNext.js", 830, PURPLE),
        ("Provider IA\nGemini", 1160, ORANGE),
        ("Supabase\nPostgreSQL", 1490, GREEN),
    ]

    top, bottom = 190, 1070
    for label, x, accent in participants:
        rounded(d, (x - 130, top, x + 130, top + 82), radius=18, fill=PANEL, outline=LINE, width=2)
        d.rounded_rectangle((x - 130, top, x - 116, top + 82), radius=7, fill=accent)
        lines = label.split("\n")
        yy = top + 18 if len(lines) == 2 else top + 30
        for idx, line in enumerate(lines):
            f = font(22 if idx == 0 else 18, idx == 0)
            w, _ = text_size(d, line, f)
            d.text((x - w / 2, yy), line, font=f, fill=INK if idx == 0 else MUTED)
            yy += 27
        dashed_line(d, (x, top + 82), (x, bottom), fill=(175, 184, 196), width=3)

    ux, fe, server, ia, db = [x for _, x, _ in participants]
    steps = [
        (ux, fe, 330, "1. Saisit titre, histoire, nombre de sc\u00e8nes", DARK, False),
        (fe, server, 410, "2. Demande de d\u00e9composition IA", DARK, False),
        (server, ia, 490, "3. Prompt structur\u00e9 + contexte", ORANGE, False),
        (ia, server, 570, "4. Retour : sc\u00e8nes, personnages, lieux", ORANGE, True),
        (server, fe, 650, "5. Proposition affich\u00e9e en pr\u00e9visualisation", PURPLE, True),
        (ux, fe, 735, "6. Valide ou ajuste la proposition", DARK, False),
        (fe, server, 815, "7. createProjectAction", DARK, False),
        (server, db, 895, "8. Insert series, episode, scenes, assets", GREEN, False),
        (db, server, 975, "9. IDs cr\u00e9\u00e9s + statut OK", GREEN, True),
        (server, fe, 1045, "10. Revalidation Next.js puis redirection", PURPLE, True),
    ]
    for x1, x2, y, label, color, is_dashed in steps:
        sequence_arrow(d, x1, x2, y, label, color=color, dashed=is_dashed)

    d.rounded_rectangle((95, 1095, 1705, 1162), radius=18, fill=LIGHT_BLUE, outline=LINE, width=2)
    d.text((125, 1116), "Point cl\u00e9 : la base de donn\u00e9es n'est mise \u00e0 jour qu'apr\u00e8s validation humaine de la proposition IA.", font=font(22, True), fill=DARK)
    im.save(ASSET_DIR / "sequence_creation_projet.png")


def screenshot_frame(title: str, subtitle: str) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new("RGB", (1800, 1100), (15, 23, 42))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((70, 65, 1730, 1035), radius=36, fill=(248, 250, 252))
    d.rounded_rectangle((70, 65, 1730, 145), radius=36, fill=(20, 30, 40))
    for i, c in enumerate([(248, 113, 113), (251, 191, 36), (52, 211, 153)]):
        d.ellipse((105 + i * 38, 94, 125 + i * 38, 114), fill=c)
    d.text((230, 91), title, font=font(30, True), fill=(255, 255, 255))
    d.text((230, 122), subtitle, font=font(18), fill=(203, 213, 225))
    return im, d


def field(d, xy, label, value="", multiline=False):
    x1, y1, x2, y2 = xy
    d.text((x1, y1 - 28), label, font=font(20, True), fill=INK)
    rounded(d, (x1, y1, x2, y2), radius=18, fill=(255, 255, 255), outline=LINE, width=2)
    if value:
        lines = wrap_text(d, value, font(19), x2 - x1 - 36)
        y = y1 + 22
        for line in lines[: (6 if multiline else 1)]:
            d.text((x1 + 18, y), line, font=font(19), fill=MUTED)
            y += 28


def pill(d, xy, label, fill, text=(255, 255, 255)):
    d.rounded_rectangle(xy, radius=18, fill=fill)
    centered_text(d, xy, label, font(18, True), fill=text)


def screenshot_creation():
    im, d = screenshot_frame("LOOKO - Nouveau projet", "Décomposer une histoire en scènes exploitables")
    field(d, (140, 240, 780, 310), "Titre du projet", "Télé-réalité : secrets sur le yacht")
    field(d, (140, 380, 780, 650), "Histoire", "Une candidate arrive dans une villa de luxe. Un secret circule entre les participants. La tension monte pendant la première soirée.", True)
    d.text((140, 720), "Nombre de scènes cible : 6", font=font(22, True), fill=INK)
    d.line((140, 775, 780, 775), fill=LINE, width=8)
    d.ellipse((420, 755, 462, 797), fill=BLUE)
    pill(d, (140, 845, 470, 905), "Décomposer avec l'IA", BLUE)
    d.text((930, 245), "Prévisualisation IA", font=font(28, True), fill=INK)
    for i, title in enumerate(["Arrivée à la villa", "Premier clash", "Révélation au salon"]):
        y = 310 + i * 150
        rounded(d, (930, y, 1630, y + 110), radius=18, fill=(255, 255, 255), outline=LINE, width=2)
        d.text((955, y + 24), f"{i + 1}. {title}", font=font(22, True), fill=INK)
        d.text((955, y + 58), "Personnages, lieu, action et dialogue proposés avant validation.", font=font(18), fill=MUTED)
    pill(d, (1270, 840, 1630, 905), "Créer le projet", GREEN)
    im.save(ASSET_DIR / "capture_creation_serie.png")


def screenshot_editor():
    im, d = screenshot_frame("LOOKO - Éditeur de scène", "Action, dialogue, images clés et bibliothèque")
    rounded(d, (130, 210, 810, 470), radius=22, fill=PANEL, outline=LINE, width=2)
    d.text((160, 235), "Action de la scène", font=font(26, True), fill=INK)
    d.text((160, 285), "@Chloé entre dans le salon VIP, regarde @Malik et cache son téléphone.", font=font(22), fill=MUTED)
    rounded(d, (130, 520, 810, 875), radius=22, fill=PANEL, outline=LINE, width=2)
    d.text((160, 545), "Dialogue", font=font(26, True), fill=INK)
    d.text((160, 600), "Chloé - Tu pensais vraiment que je n'allais rien voir ?", font=font(21), fill=MUTED)
    d.text((160, 635), "Malik - Ce n'est pas ce que tu crois.", font=font(21), fill=MUTED)
    pill(d, (560, 820, 760, 862), "Générer", BLUE)

    rounded(d, (880, 210, 1640, 875), radius=22, fill=(248, 250, 252), outline=LINE, width=2)
    for i, label in enumerate(["Images clés", "Vidéo", "Bibliothèque", "Omni Prompt"]):
        x = 925 + i * 170
        fill = BLUE if i == 0 else (226, 232, 240)
        txt = (255, 255, 255) if i == 0 else INK
        pill(d, (x, 250, x + 150, 298), label, fill, txt)
    rounded(d, (930, 345, 1250, 680), radius=22, fill=(226, 232, 240), outline=LINE, width=2)
    rounded(d, (1280, 345, 1600, 680), radius=22, fill=(226, 232, 240), outline=LINE, width=2)
    d.text((970, 705), "Image de départ", font=font(22, True), fill=INK)
    d.text((1320, 705), "Image d'arrivée", font=font(22, True), fill=INK)
    pill(d, (970, 775, 1210, 830), "Générer / importer", GREEN)
    pill(d, (1320, 775, 1560, 830), "Éditer / refaire", ORANGE)
    im.save(ASSET_DIR / "capture_editeur_scene.png")


def screenshot_video_export():
    im, d = screenshot_frame("LOOKO - Vidéo & export", "Choisir le provider, générer ou exporter le prompt")
    rounded(d, (130, 215, 1640, 875), radius=28, fill=PANEL, outline=LINE, width=2)
    d.text((170, 255), "Vidéo de la scène", font=font(32, True), fill=INK)
    d.text((170, 300), "Le fournisseur interpole entre l'image de départ et l'image d'arrivée en suivant le plan d'action.", font=font(22), fill=MUTED)
    field(d, (170, 390, 560, 455), "Fournisseur vidéo", "Kling v3 - image départ + arrivée")
    field(d, (600, 390, 810, 455), "Résolution", "720p")
    field(d, (850, 390, 1060, 455), "Langue", "EN")
    field(d, (1100, 390, 1310, 455), "Durée", "5 s")
    pill(d, (1370, 390, 1580, 455), "Animer", BLUE)
    rounded(d, (170, 535, 760, 790), radius=20, fill=(248, 250, 252), outline=LINE, width=2)
    d.text((200, 570), "Plan d'action compilé", font=font(24, True), fill=INK)
    d.text((200, 620), "Maintain the same identity, handheld camera,", font=font(20), fill=MUTED)
    d.text((200, 650), "tense reaction shot...", font=font(20), fill=MUTED)
    rounded(d, (810, 535, 1580, 790), radius=20, fill=(248, 250, 252), outline=LINE, width=2)
    d.text((840, 570), "Export prompt Grok", font=font(24, True), fill=INK)
    d.text((840, 620), "Copier le prompt final ou exporter un fichier texte pour générer la vidéo ailleurs.", font=font(20), fill=MUTED)
    pill(d, (840, 705, 1080, 760), "Copier", GREEN)
    pill(d, (1110, 705, 1410, 760), "Exporter .txt", ORANGE)
    im.save(ASSET_DIR / "capture_video_export.png")


def copy_real_screenshots():
    for name in LEGACY_SYNTHETIC_SCREENSHOTS:
        path = ASSET_DIR / name
        if path.exists():
            path.unlink()
    for target, source in REAL_SCREENSHOTS.items():
        if source.exists():
            copyfile(source, ASSET_DIR / target)


def generate_report_assets():
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    save_logo_assets()
    architecture_diagram()
    database_diagram()
    sequence_project_creation_diagram()
    copy_real_screenshots()


if __name__ == "__main__":
    generate_report_assets()
    print(ASSET_DIR)
