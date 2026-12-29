// Read the legacy 'extreme' key at the preference boundary only.
// All surfaces offer the same three choices, independently of model length.
export const displayLevels=['high','medium','low'] as const
export function displayLevel(value:unknown):typeof displayLevels[number] | undefined{
  return value==='extreme'?'high':displayLevels.find(level=>level===value)
}
