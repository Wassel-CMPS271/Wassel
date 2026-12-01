import { Button } from "@/components/ui/Button";
import { darkTheme, sizing, spacing } from "@/styles/tokens";

const minTarget = { minHeight: sizing.tapTarget };

// Previous/Next over a fixed page size (50, SCRUM-277 decision): "Showing X–Y of total". Both buttons
// disable themselves at the ends, so a page past the last one is never reachable from here.
export function Pager({
  page, size, total, onPrevious, onNext,
}: {
  page: number;
  size: number;
  total: number;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const start = page * size + 1;
  const end = Math.min(total, (page + 1) * size);
  return (
    <div className="flex flex-wrap items-center justify-between" style={{ gap: spacing.sm }}>
      <p className="text-sm" style={{ color: darkTheme.text.secondary }}>
        Showing {start}–{end} of {total}
      </p>
      <div className="flex" style={{ gap: spacing.sm }}>
        <Button variant="secondary" style={minTarget} disabled={page === 0} onClick={onPrevious}>
          Previous
        </Button>
        <Button variant="secondary" style={minTarget} disabled={end >= total} onClick={onNext}>
          Next
        </Button>
      </div>
    </div>
  );
}
