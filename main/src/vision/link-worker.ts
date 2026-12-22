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
      // Capture left-to-center Runeshape panel (x: 8%..48%, y: 15%..78%)
      const cropX = Math.floor(screenshot.width * 0.08);
      const cropY = Math.floor(screenshot.height * 0.15);
      const cropW = Math.floor(screenshot.width * 0.4);
      const cropH = Math.floor(screenshot.height * 0.63);
      const roiRect = new Bindings.cv.Rect(cropX, cropY, cropW, cropH);
      const cropped = colorMat.roi(roiRect);
      const grayMat = new Bindings.cv.Mat();
      const scaledMat = new Bindings.cv.Mat();

      elapsed += timeIt(() => {
        // CV_8UC4 (BGRA) requires COLOR_BGRA2GRAY (4 channels -> 1 channel)
        Bindings.cv.cvtColor(cropped, grayMat, Bindings.cv.COLOR_BGRA2GRAY);
        Bindings.cv.resize(
          grayMat,
          scaledMat,
          new Bindings.cv.Size(
            Math.floor(grayMat.cols * 1.5),
            Math.floor(grayMat.rows * 1.5),
          ),
          0,
          0,
          Bindings.cv.INTER_LINEAR,
        );
      });
      cropped.delete();
      grayMat.delete();
      colorMat.delete();

      Bindings.ocrSetImage(
        scaledMat.data,
        scaledMat.cols,
        scaledMat.rows,
        scaledMat.channels(),
      );
      scaledMat.delete();

      Bindings.tessApi.SetVariable("tessedit_pageseg_mode", "6");
      elapsed += timeIt(() => {
        Bindings.tessApi.Recognize();
      });

      const rawText: string = Bindings.tessApi.GetUTF8Text() || "";
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length >= 3);

      return { elapsed, lines, error: null as string | null };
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
