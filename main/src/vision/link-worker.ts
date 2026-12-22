import { parentPort } from "worker_threads";
import * as Comlink from "comlink";
import nodeEndpoint from "comlink/dist/umd/node-adapter";
import * as Bindings from "./wasm-bindings";
import { HeistGemFinder } from "./HeistGemFinder";
import { ImageData, timeIt } from "./utils";

let _heistGems: HeistGemFinder | null = null;
let _isReady = false;
let _changeLangPromise = Promise.resolve();

const WorkerBody = {
  async init(binDir: string) {
    await Bindings.init(binDir);
    _isReady = true;
    try {
      _heistGems = await HeistGemFinder.create(binDir);
    } catch {
      // heist-lock.bmp not required for general screen OCR
    }
  },
  async changeLanguage(lang: string, binDir: string) {
    await _changeLangPromise;
    _changeLangPromise = Bindings.changeLanguage(lang, binDir);
    await _changeLangPromise;
  },
  async findHeistGems(screenshot: ImageData) {
    await _changeLangPromise;
    if (!_heistGems) {
      return {
        elapsed: 0,
        matches: 0,
        clusters: 0,
        linesMin: 0,
        linesMax: 0,
        recognized: [],
      };
    }
    return _heistGems.ocrScreenshot(screenshot);
  },
  async ocrScreenText(screenshot: ImageData) {
    await _changeLangPromise;
    if (!_isReady || !Bindings.tessApi || !Bindings.cv) {
      return { elapsed: 0, lines: [] as string[], error: "OCR_NOT_READY" };
    }

    try {
      let elapsed = 0;
      const colorMat = Bindings.cvMatFromImage(screenshot);
      const cropX = Math.floor(screenshot.width * 0.05);
      const cropY = Math.floor(screenshot.height * 0.14);
      const cropW = Math.floor(screenshot.width * 0.45);
      const cropH = Math.floor(screenshot.height * 0.65);
      const roiRect = new Bindings.cv.Rect(cropX, cropY, cropW, cropH);
      const cropped = colorMat.roi(roiRect);
      const grayMat = new Bindings.cv.Mat();
      const scaledMat = new Bindings.cv.Mat();
      const binMat = new Bindings.cv.Mat();

      elapsed += timeIt(() => {
        Bindings.cv.cvtColor(cropped, grayMat, Bindings.cv.COLOR_BGRA2GRAY);
        Bindings.cv.resize(
          grayMat,
          scaledMat,
          new Bindings.cv.Size(grayMat.cols * 2, grayMat.rows * 2),
          0,
          0,
          Bindings.cv.INTER_LINEAR,
        );
        // Threshold dark ink (< 115) on light parchment -> pure black text on white
        Bindings.cv.threshold(
          scaledMat,
          binMat,
          115,
          255,
          Bindings.cv.THRESH_BINARY,
        );
      });
      cropped.delete();
      grayMat.delete();
      scaledMat.delete();
      colorMat.delete();

      Bindings.ocrSetImage(
        binMat.data,
        binMat.cols,
        binMat.rows,
        binMat.channels(),
      );
      binMat.delete();

      Bindings.tessApi.SetVariable("tessedit_pageseg_mode", "6");
      elapsed += timeIt(() => {
        Bindings.tessApi.Recognize();
      });

      const rawText: string = Bindings.tessApi.GetUTF8Text() || "";
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length >= 3);

      return {
        elapsed,
        lines:
          lines.length > 0
            ? lines
            : [`[diag: ${screenshot.width}x${screenshot.height}, 0 lines]`],
        error: null as string | null,
      };
    } catch (err) {
      return {
        elapsed: 0,
        lines: [] as string[],
        error: `OCR_ERR: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  },
};
Comlink.expose(WorkerBody, nodeEndpoint(parentPort!));

export type WorkerAPI = Comlink.Remote<typeof WorkerBody>;
