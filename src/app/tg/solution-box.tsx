import { TgMarkdown } from "./tg-markdown";
import { LETTERS } from "./choices";

export interface Solution {
  correctOptionId: string | null;
  answers: string[];
  explanationMd: string | null;
}

/** The right answer of a question and why. */
export function SolutionBox({ solution, options }: { solution: Solution; options: { id: string }[] }) {
  const letter = LETTERS[options.findIndex((o) => o.id === solution.correctOptionId)];
  if (!letter && !solution.answers.length && !solution.explanationMd) return null;
  return (
    <div className="card rise flex flex-col gap-1.5 px-3.5 py-3 text-[14px] leading-[1.55]">
      <p className="font-semibold text-ink">
        To&apos;g&apos;ri javob: {letter ? <span className="mono">{letter}</span> : solution.answers.join(" yoki ")}
      </p>
      {solution.explanationMd && <TgMarkdown source={solution.explanationMd} className="text-[14px] [&.prose]:text-ink2" />}
    </div>
  );
}
