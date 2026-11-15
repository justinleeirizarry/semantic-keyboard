// The space under the word: the melody beside the words' tone, the words on the map of meanings, or the history.
import ContourChart from "./ContourChart";
import PlayHistory from "./PlayHistory";
import WordMap, { type MapPoint } from "./WordMap";
import type { PlayedNote } from "../session/session";

export type View = "line" | "map" | "list";

export default function ChartView({ view, points, dims, history, height }: {
  view: View; points: MapPoint[]; dims: string[] | null; history: PlayedNote[]; height?: number;
}) {
  if (view === "list") return (
    // px-5: room for the newest row's dot; the bottom fades so a longer list reads as scrolling, and pb-10 lets the
    // last row scroll clear of the fade
    <div className="mx-auto max-w-[38.5rem] overflow-auto px-5 pb-10 [mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]"
         style={{ height }}><PlayHistory history={history} /></div>
  );
  if (view === "map" && dims) return <WordMap points={points} dims={dims} height={height} />;
  return <ContourChart points={points} height={height} />;
}
