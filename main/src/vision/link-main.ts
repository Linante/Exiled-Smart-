import { Worker } from "worker_threads";
import * as Comlink from "comlink";
import nodeEndpoint from "comlink/dist/umd/node-adapter";
import type { WorkerAPI } from "./link-worker";
import type { ImageData } from "./utils";
import { app, net } from "electron";
import path from "path";
import fs from "fs/promises";

const OCR_FILES: Array<{ name: string; urls: string[] }> = [
  {
    name: "tesseract-core-simd.js",
    urls: [
      "https://githubusercontent.com",
      "https://jsdelivr.net",
    ],
  },
  {
    name: "tesseract-core-simd.wasm",
    urls: [
      "https://githubusercontent.com",
      "https://jsdelivr.net",
    ],
  },
  {
    name: "opencv.js",
    urls: [
      "https://githubusercontent.com",
      "https://opencv.org",
    ],
  },
  {
    name: "eng.traineddata",
    urls: [
      "https://githubusercontent.com",
    ],
  },
];

async function downloadFile(urls: string[], destPath: string): Promise<boolean> {
  for (const url of urls) {
    try {
      const resp = await net.fetch(url);
      if (!resp.ok) continue;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.byteLength < 1000) continue;
      await fs.writeFile(destPath, buf);
      return true;
    } catch {
      // try next mirror
    }
  }
  return false;
}

export class OcrWorker {
  private binDir = path.join(app.getPath("userData"), "apt-data/cv-ocr");
  private api: Comlink.Remote<WorkerAPI>;
  private lang = "en";
  private initialized = false;
  private downloading: Promise<boolean> | null = null;

  private constructor() {
    const worker = new Worker(path.join(__dirname, "vision.js"));
    this.api = Comlink.wrap<WorkerAPI>(nodeEndpoint(worker));
  }

  static async create() {
    const worker = new OcrWorker();
    await worker.tryInit();
    return worker;
  }

  private async tryInit(): Promise<boolean> {
    if (this.initialized) return true;
    try {
      await this.api.init(this.binDir);
      await this.api.changeLanguage(this.lang || "en", this.binDir);
      this.initialized = true;
      return true;
    } catch {
      return false;
    }
  }

  private async ensureDownloaded(): Promise<boolean> {
    if (await this.tryInit()) return true;
    if (this.downloading) return this.downloading;

    this.downloading = (async () => {
      try {
        await fs.mkdir(this.binDir, { recursive: true });
        for (const file of OCR_FILES) {
          const targetPath = path.join(this.binDir, file.name);
          let exists = false;
          try {
            const st = await fs.stat(targetPath);
            exists = st.size > 1000;
          } catch {}
          if (!exists) {
            const ok = await downloadFile(file.urls, targetPath);
            if (!ok) return false;
          }
        }
        return await this.tryInit();
      } catch {
        return false;
      } finally {
        this.downloading = null;
      }
    })();

    return this.downloading;
  }

  async updateOptions(lang: string) {
    this.lang = lang || "en";
    if (!this.initialized) return;
    try {
      await this.api.changeLanguage(this.lang, this.binDir);
    } catch {}
  }

  async findHeistGems(image: ImageData) {
    const result = await this.api.findHeistGems(
      Comlink.transfer(image, [image.data.buffer]),
    );
    return result;
  }

  async ocrScreenText(image: ImageData) {
    if (!this.initialized) {
      if (this.downloading) {
        return { elapsed: 0, lines: [] as string[], error: "OCR_DOWNLOADING" };
      }
      void this.ensureDownloaded();
      return { elapsed: 0, lines: [] as string[], error: "OCR_DOWNLOADING" };
    }
    const result = await this.api.ocrScreenText(
      Comlink.transfer(image, [image.data.buffer]),
    );
    return result;
  }
}
