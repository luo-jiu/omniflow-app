import { useEffect, useState } from 'react';

export function useDebouncedTagKeyword(value: string): string {
  const [keyword, setKeyword] = useState(value.trim());
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value]);
  return keyword;
}
