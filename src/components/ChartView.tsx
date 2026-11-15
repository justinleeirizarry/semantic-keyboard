// The space under the word: melody chart, word map, or history.
import ContourChart from "./ContourChart";
import PlayHistory from "./PlayHistory";
import WordMap, { type MapPoint } from "./WordMap";
import type { PlayedNote } from "../session/session";

export type View = "line" | "map" | "list";

export default function ChartView({ view, points, dims, history, height }: {
  view: View; points: MapPoint[]; dims: string[] | null; history: PlayedNote[]; height?: number;
}) {
  if (view === "list") return (
    // the bottom fades so a long list reads as scrolling; pb-10 lets the last row scroll clear of the fade
    <div className="mx-auto max-w-[38.5rem] overflow-auto px-5 pb-10 [mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]"
         style={{ height }}><PlayHistory history={history} /></div>
  );
  if (view === "map" && dims) return <WordMap points={points} dims={dims} height={height} />;
  return <ContourChart points={points} height={height} />;
}
