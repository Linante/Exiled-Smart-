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

    let elapsed = 0;
    const colorMat = Bindings.cvMatFromImage(screenshot);
    // Crop center 70% width x 75% height where PoE 2 UI windows appear
    const cropX = Math.floor(screenshot.width * 0.15);
    const cropY = Math.floor(screenshot.height * 0.1);
    const cropW = Math.floor(screenshot.width * 0.7);
    const cropH = Math.floor(screenshot.height * 0.75);
    const roiRect = new Bindings.cv.Rect(cropX, cropY, cropW, cropH);
    const cropped = colorMat.roi(roiRect);
    const grayMat = new Bindings.cv.Mat();

    elapsed += timeIt(() => {
      Bindings.cv.cvtColor(cropped, grayMat, Bindings.cv.COLOR_BGR2GRAY);
      // Invert bright text on dark PoE 2 UI background for high Tesseract accuracy
      Bindings.cv.bitwise_not(grayMat, grayMat);
    });
    cropped.delete();
    colorMat.delete();

    Bindings.ocrSetImage(
      grayMat.data,
      grayMat.cols,
      grayMat.rows,
      grayMat.channels(),
    );
    grayMat.delete();

    // PSM 11 = Sparse text: find as much text as possible in no particular order
    Bindings.tessApi.SetVariable("tessedit_pageseg_mode", "11");
    elapsed += timeIt(() => {
      Bindings.tessApi.Recognize();
    });

    const rawText: string = Bindings.tessApi.GetUTF8Text() || "";
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 4);

    return { elapsed, lines, error: null as string | null };
  },
};
Comlink.expose(WorkerBody, nodeEndpoint(parentPort!));

export type WorkerAPI = Comlink.Remote<typeof WorkerBody>;
