import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface ClassroomCoursesResponse {
  courses?: Array<{
    id: string;
    name: string;
    section?: string;
    alternateLink?: string;
  }>;
}

export async function listClassroomCourses(accessToken: string): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<ClassroomCoursesResponse>(
    'https://classroom.googleapis.com/v1/courses?pageSize=8',
    accessToken
  );

  return (data.courses ?? []).map((c) => ({
    id: c.id,
    title: c.name,
    subtitle: c.section,
    url: c.alternateLink,
  }));
}
