export type FilterBarProps = {
  showSearch?: boolean
  showSort?: boolean
  isCompact?: boolean
  hideReset?: boolean
}

export function FilterBar({ showSearch, showSort, isCompact, hideReset }: FilterBarProps) {
  return (
    <div data-compact={isCompact}>
      {showSearch ? <input type="search" /> : null}
      {showSort ? <select /> : null}
      {!hideReset ? <button type="button">Reset</button> : null}
    </div>
  )
}
