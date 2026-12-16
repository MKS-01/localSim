import { expect, test } from "bun:test";
import { appArgs, openUrlArgs } from "../src/android/adb.ts";

test("builds single-quoted device commands", () => {
  expect(appArgs("stop", "dev.localsim.movieshelf")).toEqual([
    "shell",
    "am force-stop 'dev.localsim.movieshelf'",
  ]);
  expect(appArgs("uninstall", "dev.localsim.movieshelf")).toEqual([
    "uninstall",
    "dev.localsim.movieshelf",
  ]);
  expect(openUrlArgs("movieshelf://film/1?a=b&c=d")).toEqual([
    "shell",
    "am start -a android.intent.action.VIEW -d 'movieshelf://film/1?a=b&c=d'",
  ]);
});

test("refuses values that could escape the quotes, even if the wire let them through", () => {
  expect(appArgs("launch", "a';reboot;'.b")).toBeNull();
  expect(openUrlArgs("https://x/'$(reboot)'")).toBeNull();
  expect(openUrlArgs("https://x/a b")).toBeNull();
  expect(openUrlArgs("javascript")).toBeNull();
});
