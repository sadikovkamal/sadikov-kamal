// Build the reference import bundles under docs/examples/ (format v3):
//
//   sample-batch.zip  ← docs/examples/sample-batch/ (problems.md + images/),
//                        zipped as-is with forward-slash paths
//   sample-tests/tests.xlsx + sample-tests.zip  ← generated here: a tests
//                        sheet using every v3 column, plus its images
//   sample-course.zip ← docs/examples/sample-course/ (docs/course-format.md),
//                        zipped as-is
//
// The references (S000005, T000001, A000011, …) match `npm run db:seed`;
// on a real database replace them with your own codes or slugs.
//
// (sample-course names topic T1.1 and problem M3900-q2-b02-07: see the README.)
//
// Run: npx tsx scripts/build-sample-zip.ts

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";

const EXAMPLES = resolve(__dirname, "..", "docs", "examples");

function addDir(zip: JSZip, root: string, dir = root) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) addDir(zip, root, full);
    else zip.file(relative(root, full).split(sep).join("/"), readFileSync(full));
  }
}

async function testsSheet(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Testlar");
  ws.columns = [
    "turi", "savol", "a", "b", "c", "d", "javob", "rejim", "xatolik", "izoh",
    "mavzular", "yosh", "external_id", "daraja", "manba", "rasm", "asl_matn", "asl_til",
  ].map((h) => ({ header: h, key: h, width: h === "savol" || h === "asl_matn" ? 40 : 12 }));
  ws.addRow({
    turi: "yopiq",
    savol: "$2+3$ nechaga teng?",
    a: "4", b: "5", c: "6",
    javob: "B",
    izoh: "$2+3=5$",
    mavzular: "T000001",
    yosh: "A000005",
    external_id: "SAMPLE-T-01",
    daraja: 0,
    manba: "S000008",
  });
  ws.addRow({
    turi: "yopiq",
    savol: "Chizmadagi uchburchakning nechta tomoni bor?",
    a: "2", b: "3", c: "4", d: "![](images/test-fig.svg)",
    javob: "B",
    mavzular: "T000002",
    yosh: "A000005, A000006",
    external_id: "SAMPLE-T-02",
    daraja: 1,
    rasm: "test-fig.png",
    asl_matn: "Сколько сторон у треугольника на рисунке?",
    asl_til: "ru",
  });
  ws.addRow({
    turi: "ochiq",
    savol: "$\\frac{1}{2}$ ni o'nli kasrda yozing",
    javob: "0.5; 1/2",
    rejim: "son",
    xatolik: 0,
    external_id: "SAMPLE-T-03",
  });
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

async function main() {
  // Problems bundle: the folder is the source of truth.
  const batch = new JSZip();
  addDir(batch, join(EXAMPLES, "sample-batch"));
  const batchBuf = await batch.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  writeFileSync(join(EXAMPLES, "sample-batch.zip"), batchBuf);
  console.log(`Wrote sample-batch.zip (${batchBuf.length} bytes)`);

  // Tests bundle: tests.xlsx + images/ (reuses the problem sample images).
  const testsDir = join(EXAMPLES, "sample-tests");
  mkdirSync(join(testsDir, "images"), { recursive: true });
  writeFileSync(join(testsDir, "tests.xlsx"), await testsSheet());
  writeFileSync(
    join(testsDir, "images", "test-fig.png"),
    readFileSync(join(EXAMPLES, "sample-batch", "images", "sample-fig1.png"))
  );
  writeFileSync(
    join(testsDir, "images", "test-fig.svg"),
    readFileSync(join(EXAMPLES, "sample-batch", "images", "sample-fig3.svg"))
  );
  const tests = new JSZip();
  addDir(tests, testsDir);
  const testsBuf = await tests.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  writeFileSync(join(EXAMPLES, "sample-tests.zip"), testsBuf);
  console.log(`Wrote sample-tests.zip (${testsBuf.length} bytes)`);

  const course = new JSZip();
  addDir(course, join(EXAMPLES, "sample-course"));
  const courseBuf = await course.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  writeFileSync(join(EXAMPLES, "sample-course.zip"), courseBuf);
  console.log(`Wrote sample-course.zip (${courseBuf.length} bytes)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
