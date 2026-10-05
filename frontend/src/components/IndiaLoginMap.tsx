'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import india from '@svg-maps/india';

export interface LoginStateStatistic {
  state: string;
  sessions: number;
  unique_users: number;
  cities: number;
  districts: number;
  online_users: number;
}

export interface LoginCityStatistic {
  city: string;
  state: string;
  district: string;
  sessions: number;
  unique_users: number;
  most_recent_login: string;
  online_users: number;
  latitude?: number | null;
  longitude?: number | null;
}

export interface LoginDistrictStatistic {
  district: string;
  sessions: number;
  unique_users: number;
  cities: number;
  online_users: number;
}

function normalized(value: string) {
  return value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
}

const STATE_ALIASES: Record<string, string> = {
  'nationalcapitalterritoryofdelhi': 'delhi',
  'nctofdelhi': 'delhi',
  'odisha': 'odisha',
  'orissa': 'odisha',
  'uttaranchal': 'uttarakhand',
  'pondicherry': 'puducherry',
  'jammuandkashmir': 'jammuandkashmir',
};

function stateKey(value: string) {
  const key = normalized(value);
  return STATE_ALIASES[key] || key;
}

function intensity(value: number, maximum: number) {
  if (!value || !maximum) return 0;
  return Math.min(1, Math.log1p(value) / Math.log1p(maximum));
}

export default function IndiaLoginMap({
  states, districts, cities, selectedState, selectedDistrict, onSelectState, onSelectDistrict, onSelectCity,
}: {
  states: LoginStateStatistic[];
  districts: LoginDistrictStatistic[];
  cities: LoginCityStatistic[];
  selectedState: string;
  selectedDistrict: string;
  onSelectState: (state: string) => void;
  onSelectDistrict: (district: string) => void;
  onSelectCity: (city: string) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [mapViewBox, setMapViewBox] = useState(india.viewBox);
  const pathRefs = useRef(new Map<string, SVGPathElement>());
  const stateLookup = useMemo(() => new Map(states.map((item) => [stateKey(item.state), item])), [states]);
  const maxSessions = Math.max(0, ...states.map((item) => item.sessions));
  const bounds = mapViewBox.split(/[ ,]+/).map(Number);
  const [viewX, viewY, viewWidth, viewHeight] = bounds;

  useEffect(() => {
    if (!selectedState) {
      setMapViewBox(india.viewBox);
      return;
    }
    const location = india.locations.find((item) => stateKey(item.name) === stateKey(selectedState));
    const path = location ? pathRefs.current.get(location.id) : null;
    if (!path) return;
    const bounds = path.getBBox();
    const paddingX = Math.max(8, bounds.width * 0.2);
    const paddingY = Math.max(8, bounds.height * 0.2);
    setMapViewBox(`${bounds.x - paddingX} ${bounds.y - paddingY} ${bounds.width + paddingX * 2} ${bounds.height + paddingY * 2}`);
  }, [selectedState]);

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
      <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div><h3 className="font-semibold text-slate-900">India login activity</h3><p className="mt-1 text-xs text-slate-500">Select a state to zoom into its districts. Geography is approximate and IP-derived.</p></div>
          <div className="flex items-center gap-2 text-xs text-slate-500"><span className="h-2.5 w-2.5 rounded-sm bg-teal-200" />Lower <span className="h-2.5 w-2.5 rounded-sm bg-teal-800" />Higher</div>
        </div>
        <div className="relative mx-auto max-w-[590px]">
          <svg viewBox={mapViewBox} role="img" aria-label="Interactive map of India showing login sessions by state" className="h-auto max-h-[620px] w-full overflow-visible">
            {india.locations.map((location) => {
              const data = stateLookup.get(stateKey(location.name));
              const heat = intensity(data?.sessions || 0, maxSessions);
              const selected = stateKey(selectedState) === stateKey(location.name);
              const hoveredState = hovered === location.id;
              const fill = heat === 0 ? '#e8eef0' : heat > 0.72 ? '#0f766e' : heat > 0.48 ? '#299887' : heat > 0.23 ? '#76c3b4' : '#c4e6df';
              return <path
                key={location.id}
                ref={(element) => { if (element) pathRefs.current.set(location.id, element); else pathRefs.current.delete(location.id); }}
                d={location.path}
                fill={fill}
                stroke={selected || hoveredState ? '#0f172a' : '#ffffff'}
                strokeWidth={selected || hoveredState ? 1.8 : 0.8}
                vectorEffect="non-scaling-stroke"
                role="button"
                tabIndex={0}
                aria-label={`${location.name}: ${data?.sessions || 0} login sessions, ${data?.unique_users || 0} unique users`}
                onMouseEnter={() => setHovered(location.id)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(location.id)}
                onBlur={() => setHovered(null)}
                onClick={() => onSelectState(location.name)}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectState(location.name); } }}
                className="cursor-pointer transition-colors duration-150 hover:brightness-95 focus:outline-none"
              ><title>{location.name}: {data?.sessions || 0} sessions · {data?.unique_users || 0} unique users</title></path>;
            })}
            {!selectedState && cities.filter((city) => city.latitude !== null && city.latitude !== undefined && city.longitude !== null && city.longitude !== undefined).slice(0, 20).map((city) => {
              const x = viewX + ((Number(city.longitude) - 67.5) / (98.5 - 67.5)) * viewWidth;
              const y = viewY + ((37.5 - Number(city.latitude)) / (37.5 - 6.0)) * viewHeight;
              return <g key={`${city.city}-${city.district}`} onClick={() => onSelectCity(city.city)} className="cursor-pointer">
                <circle cx={x} cy={y} r={Math.min(7, 3 + Math.log1p(city.sessions))} fill="#e11d48" fillOpacity="0.85" stroke="white" strokeWidth="1.4" />
                <title>{city.city}: {city.sessions} login sessions</title>
              </g>;
            })}
          </svg>
          {hovered && (() => {
            const location = india.locations.find((item) => item.id === hovered);
            const data = location ? stateLookup.get(stateKey(location.name)) : undefined;
            if (!location) return null;
            return <div className="pointer-events-none absolute left-3 top-3 rounded-md border border-slate-200 bg-white/95 px-3 py-2 shadow-sm">
              <p className="text-sm font-semibold text-slate-900">{location.name}</p>
              <p className="mt-1 text-xs text-slate-600">{data?.sessions || 0} sessions · {data?.unique_users || 0} unique users</p>
              <p className="text-xs text-slate-500">{data?.online_users || 0} online · {data?.cities || 0} cities</p>
            </div>;
          })()}
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-400">State map: @svg-maps/india, CC BY 4.0. Red markers show IP coordinates when available.</p>
        {selectedState && <button type="button" onClick={() => onSelectState('')} className="mt-3 w-full text-center text-xs font-semibold text-teal-800 hover:text-teal-950">Reset to full India map</button>}
      </div>
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-4"><div><h3 className="font-semibold text-slate-900">{selectedState ? `${selectedState} districts` : 'State-wise activity'}</h3><p className="mt-1 text-xs text-slate-500">{selectedState ? 'Select a district for city details.' : 'Sorted by login sessions.'}</p></div>{selectedState && <button type="button" onClick={() => onSelectState('')} className="text-xs font-semibold text-teal-800 hover:text-teal-950">All states</button>}</div>
        {selectedState ? <div className="max-h-[580px] divide-y divide-slate-100 overflow-y-auto">{districts.length ? districts.map((item) => <button key={item.district} type="button" onClick={() => onSelectDistrict(item.district)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"><span><span className="block text-sm font-medium text-slate-900">{item.district}</span><span className="mt-0.5 block text-xs text-slate-500">{item.unique_users} unique · {item.online_users} online · {item.cities} cities</span></span><span className="text-sm font-semibold tabular-nums text-slate-800">{item.sessions}</span></button>) : <p className="px-4 py-10 text-center text-sm text-slate-500">No district detail is available for this state.</p>}</div> : <div className="max-h-[580px] divide-y divide-slate-100 overflow-y-auto">{states.length ? states.map((item) => <button key={item.state} type="button" onClick={() => onSelectState(item.state)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{item.state}</span><span className="mt-0.5 block text-xs text-slate-500">{item.unique_users} unique users · {item.online_users} online · {item.cities} cities</span></span><span className="text-sm font-semibold tabular-nums text-slate-800">{item.sessions}</span></button>) : <p className="px-4 py-10 text-center text-sm text-slate-500">No located state login data for this range.</p>}</div>}
        {selectedState && cities.length > 0 && <div className="border-t border-slate-100"><div className="flex items-center justify-between px-4 py-3"><p className="text-xs font-semibold uppercase text-slate-500">{selectedDistrict ? 'Cities in selected district' : 'Cities in selected state'}</p>{selectedDistrict && <button type="button" onClick={() => onSelectDistrict('')} className="text-xs font-semibold text-teal-800">All districts</button>}</div>{cities.map((city) => <button key={`${city.city}-${city.district}`} type="button" onClick={() => onSelectCity(city.city)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"><span><span className="block text-sm font-medium text-slate-900">{city.city}</span><span className="text-xs text-slate-500">{city.unique_users} unique · {city.online_users} online</span></span><span className="text-sm font-semibold">{city.sessions}</span></button>)}</div>}
      </div>
    </div>
  );
}
