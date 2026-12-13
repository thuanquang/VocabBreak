import { useEffect, useState } from 'react';

export type Route = 'welcome' | 'today' | 'practice' | 'words' | 'words/add' | 'progress' | 'settings' | 'account';

const ROUTES: Route[] = ['welcome', 'today', 'practice', 'words', 'words/add', 'progress', 'settings', 'account'];

function parse(): Route {
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  return (ROUTES as string[]).includes(h) ? (h as Route) : 'today';
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function navigate(route: Route): void {
  if (location.hash !== `#/${route}`) location.hash = `#/${route}`;
}
