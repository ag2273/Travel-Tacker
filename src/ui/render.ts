import type { RouteSnapshot, Snapshot } from '../snapshot';

const ROUTE_LABELS: Record<RouteSnapshot['id'], string> = {
  'CAI-RUH': 'القاهرة إلى الرياض',
  'RUH-CAI': 'الرياض إلى القاهرة',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function renderRoute(route: RouteSnapshot, generatedAt: string): HTMLElement {
  const section = el('section', undefined, `route route-${route.id}`);
  section.dataset.route = route.id;

  const header = el('header', undefined, 'route-header');
  header.append(
    el('h2', ROUTE_LABELS[route.id]),
    el('span', `${route.origin} → ${route.destination}`, 'route-code'),
    el('p', `آخر تحديث: ${new Date(generatedAt).toLocaleString('ar-EG')}`, 'updated'),
  );

  const table = el('table');
  const head = el('thead').appendChild(el('tr'));
  for (const h of ['الرحلة', 'الشركة', 'الإقلاع']) head.append(el('th', h));
  table.append(head.parentElement!);

  const body = el('tbody');
  for (const f of route.schedule) {
    const row = el('tr');
    row.append(
      el('td', f.flightNumber, 'flight-number'),
      el('td', f.airline),
      el('td', f.scheduledDepartureLocal, 'time'),
    );
    body.append(row);
  }
  table.append(body);

  section.append(header, table);
  return section;
}

export function renderApp(root: HTMLElement, snapshot: Snapshot): void {
  root.replaceChildren(
    ...snapshot.routes.map((r) => renderRoute(r, snapshot.generatedAt)),
    el('footer', 'البيانات: AeroDataBox'),
  );
}
