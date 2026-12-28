// FILE: src/pages/coach/student/CoachStudentWeeklyProgramPage.tsx
import React from 'react';
import { WeeklyProgramStudioView } from '@/components/program/WeeklyProgramStudioView';
import type { PageComponentProps } from '@/lib/config/page-registry';

export const CoachStudentWeeklyProgramPage: React.FC<PageComponentProps> = ({
  params,
}) => {
  return (
    <WeeklyProgramStudioView
      explicitStudentUid={params.studentId ?? null}
    />
  );
};

export default CoachStudentWeeklyProgramPage;
