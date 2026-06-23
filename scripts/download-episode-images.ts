import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

type EpisodeRow = {
  id: string;
  title: string | null;
  order_index: number;
};

type SceneRow = {
  id: string;
  title: string | null;
  episode_id: string;
  order_index: number;
  start_image_url: string | null;
  end_image_url: string | null;
};

type DownloadItem = {
  episodeOrder: number;
  episodeTitle: string;
  sceneOrder: number;
  sceneTitle: string;
  kind: "start" | "end";
  url: string;
};

type ManifestRow = DownloadItem & {
  filePath: string;
};

const projectId = process.env.PROJECT_ID;
if (!projectId) {
  throw new Error("PROJECT_ID manquant.");
}

const supabaseUrl = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!serviceKey) {
  throw new Error("SUPABASE_SERVICE_ROLE_KEY manquant.");
}

const outputDir =
  process.env.OUTPUT_DIR ??
  path.resolve(process.cwd(), "downloads", `project-${projectId}-images`);

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
};

function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function getFileExtension(url: string, contentType: string | null): string {
  if (contentType) {
    if (contentType.includes("image/png")) return ".png";
    if (contentType.includes("image/webp")) return ".webp";
    if (contentType.includes("image/gif")) return ".gif";
    if (contentType.includes("image/jpeg")) return ".jpg";
  }
  try {
    const pathname = new URL(url).pathname;
    const rawExt = path.extname(pathname);
    if (rawExt) return rawExt.toLowerCase();
  } catch {
    // URL parse errors should not happen in normal flow.
  }
  return ".jpg";
}

async function supabaseRest<T>(relativePath: string): Promise<T> {
  const url = `${supabaseUrl}/rest/v1/${relativePath}`;
  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(
      `REST ${response.status} ${response.statusText} for ${relativePath}`
    );
  }
  return (await response.json()) as T;
}

function escapeCsv(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

async function main() {
  const episodes = await supabaseRest<EpisodeRow[]>(
    `episodes?select=id,title,order_index&series_id=eq.${projectId}&order=order_index.asc`
  );
  if (episodes.length === 0) {
    throw new Error(`Aucun episode trouve pour projectId=${projectId}`);
  }

  const scenes = await supabaseRest<SceneRow[]>(
    "scenes" +
      "?select=id,title,episode_id,order_index,start_image_url,end_image_url" +
      `&series_id=eq.${projectId}`
  );

  const episodesById = new Map(episodes.map((ep) => [ep.id, ep]));
  const downloadItems: DownloadItem[] = [];
  for (const scene of scenes) {
    const episode = episodesById.get(scene.episode_id);
    if (!episode) {
      throw new Error(
        `Scene ${scene.id} reference un episode absent: ${scene.episode_id}`
      );
    }
    const sceneTitle = scene.title?.trim() || `scene_${scene.order_index}`;
    const episodeTitle = episode.title?.trim() || `episode_${episode.order_index}`;

    if (scene.start_image_url) {
      downloadItems.push({
        episodeOrder: episode.order_index,
        episodeTitle,
        sceneOrder: scene.order_index,
        sceneTitle,
        kind: "start",
        url: scene.start_image_url,
      });
    }
    if (scene.end_image_url) {
      downloadItems.push({
        episodeOrder: episode.order_index,
        episodeTitle,
        sceneOrder: scene.order_index,
        sceneTitle,
        kind: "end",
        url: scene.end_image_url,
      });
    }
  }

  if (downloadItems.length === 0) {
    throw new Error(`Aucune image a telecharger pour projectId=${projectId}`);
  }

  await mkdir(outputDir, { recursive: true });
  const manifest: ManifestRow[] = [];
  const downloadedByUrl = new Map<string, string>();

  for (const item of downloadItems) {
    const episodeFolderName = `episode_${String(item.episodeOrder).padStart(
      3,
      "0"
    )}_${slugify(item.episodeTitle)}`;
    const episodeDir = path.join(outputDir, episodeFolderName);
    await mkdir(episodeDir, { recursive: true });

    let savedPath = downloadedByUrl.get(item.url);
    if (!savedPath) {
      const response = await fetch(item.url);
      if (!response.ok) {
        throw new Error(
          `Download fail (${response.status}) for scene ${item.sceneTitle}: ${item.url}`
        );
      }
      const contentType = response.headers.get("content-type");
      const ext = getFileExtension(item.url, contentType);
      const fileName =
        `scene_${String(item.sceneOrder).padStart(3, "0")}_` +
        `${slugify(item.sceneTitle)}_${item.kind}${ext}`;
      savedPath = path.join(episodeDir, fileName);
      const bytes = Buffer.from(await response.arrayBuffer());
      await writeFile(savedPath, bytes);
      downloadedByUrl.set(item.url, savedPath);
    }

    manifest.push({
      ...item,
      filePath: savedPath,
    });
  }

  const csvHeader =
    "episode_order,episode_title,scene_order,scene_title,kind,url,file_path";
  const csvLines = manifest.map((row) =>
    [
      String(row.episodeOrder),
      escapeCsv(row.episodeTitle),
      String(row.sceneOrder),
      escapeCsv(row.sceneTitle),
      row.kind,
      escapeCsv(row.url),
      escapeCsv(row.filePath),
    ].join(",")
  );
  const csv = [csvHeader, ...csvLines].join("\n");
  const manifestPath = path.join(outputDir, "manifest.csv");
  await writeFile(manifestPath, csv, "utf8");

  console.log(`Downloaded ${downloadedByUrl.size} unique image files.`);
  console.log(`Linked ${manifest.length} image references in manifest.`);
  console.log(`Output directory: ${outputDir}`);
  console.log(`Manifest: ${manifestPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
