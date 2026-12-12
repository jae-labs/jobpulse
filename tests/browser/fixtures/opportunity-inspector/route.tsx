import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { JobsView } from '../../../../src/components/jobs/JobsView';
import type { Job } from '../../../../src/types/job';
import '../../../../src/index.css';
import '../../../../src/lib/i18n';

const job: Job = {
  id: 1,
  title: 'Example opportunity',
  company: 'Example company',
  location: 'Example location',
  employment_type: 'Full time',
  status: 'new',
  relevance: 84,
  salary_text: null,
  matched_skills: [],
  url: 'https://example.invalid/job',
  source: 'Example',
  last_seen_at: '2026-01-01',
};

const jobs: Job[] = [
  job,
  {
    ...job,
    id: 2,
    title: 'Second fixture vacancy',
    relevance: 79,
    url: 'https://example.invalid/job-2',
  },
];

export function OpportunityRoute() {
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  return <JobsView jobs={jobs} selectedJob={selectedJob} onSelectJob={setSelectedJob} />;
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <BrowserRouter>
      <OpportunityRoute />
    </BrowserRouter>
  </QueryClientProvider>,
);
