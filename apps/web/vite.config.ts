import { serverWorker, studyApp } from '@study/client/vite';

export default studyApp(import.meta.url, { ...serverWorker() });
