'use client';

import Link from 'next/link';
import { ExternalLink, GitBranch } from 'lucide-react';

export interface RoleHierarchyEntry {
  name: string;
  level: number;
  departmentRequired: boolean;
  teamRequired: boolean;
  reportsToRequired: boolean;
}

interface RoleHierarchyEditorProps {
  roles: RoleHierarchyEntry[];
  disabled?: boolean;
  studioHref: string;
}

export function RoleHierarchyEditor({ roles, disabled = false, studioHref }: RoleHierarchyEditorProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 to-indigo-50 p-5">
      <div className="flex items-center gap-4">
        <div className="rounded-xl bg-white p-3 text-blue-700 shadow-sm"><GitBranch className="h-6 w-6" /></div>
        <div>
          <h3 className="font-semibold text-slate-900">Hierarchy Studio</h3>
          <p className="mt-1 text-sm text-slate-600">{roles.length} roles · build and edit the reporting structure on a dedicated canvas</p>
        </div>
      </div>
      <Link
        href={studioHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled={disabled || roles.length === 0}
        onClick={(event) => {
          if (disabled || roles.length === 0) event.preventDefault();
        }}
        className={`btn-primary inline-flex items-center gap-2 ${disabled || roles.length === 0 ? 'pointer-events-none opacity-50' : ''}`}
      >
        <ExternalLink className="h-4 w-4" />
        Open Studio
      </Link>
    </div>
  );
}
