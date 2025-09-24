export default function ScoreBadge({ score }: { score: number }) {
  const safeScore = Math.max(0, Math.min(100, isFinite(score) ? score : 0));
  const color =
    safeScore >= 85 ? "bg-green-600" :
    safeScore >= 70 ? "bg-green-500" :
    safeScore >= 55 ? "bg-yellow-500" : "bg-red-500";
  return (
    <span className={`text-white text-sm px-2 py-1 rounded ${color}`}>
      {Math.round(safeScore)}
    </span>
  );
}