import { expect, it } from "vitest";
import { destinationFiles, droppedFiles } from "../../frontend/src/uploadFiles";

it("keeps ordinary folders and loose files under the current prefix", () => {
  const file = new File(["test"], "test.txt");
  const paths = ["assets/icons/test.txt", "dist/test.txt", "test.txt"];
  const result = destinationFiles(paths.map(path => ({ path, file })), "lesson/");
  expect(result.map(item => item.key)).toEqual(paths.map(path => "lesson/" + path));
});

it("walks all dropped directory batches and publishes the contents of dist", async () => {
  const fileEntry = (name: string) => ({ name, isFile: true, file: (done: (file: File) => void) => done(new File(["test"], name)) });
  const folder = (name: string, batches: unknown[][]) => ({
    name, isFile: false, createReader: () => ({
      readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() ?? []),
    }),
  });
  const dist = folder("dist", [[fileEntry("index.html")], [folder("assets", [[fileEntry("main.js")]])]]);
  const transfer = { items: [{ kind: "file", webkitGetAsEntry: () => dist }] } as unknown as DataTransfer;
  const files = await droppedFiles(transfer);
  expect(destinationFiles(files, "").map(item => item.key)).toEqual(["index.html", "assets/main.js"]);
});
