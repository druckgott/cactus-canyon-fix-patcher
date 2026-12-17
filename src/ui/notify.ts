import { toast } from '@heroui/react';

// The result or error of an action, shown briefly; lasting states stay an Alert on the page.
export const notify = (message: string, error = false) => (error ? toast.danger(message, { timeout: 8000 }) : toast.success(message, { timeout: 4000 }));
