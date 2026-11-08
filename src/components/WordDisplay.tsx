export default function WordDisplay({ word }: { word: string | null }) {
  return (
    <div className="flex items-center justify-center h-[80px] min-w-[150px] sm:h-[120px] sm:min-w-[250px] md:h-[180px] md:min-w-[400px]">
      <div className="text-foreground text-4xl sm:text-6xl md:text-9xl font-bold tracking-tight text-center" data-testid="word">
        {word || ""}
      </div>
    </div>
  );
}
