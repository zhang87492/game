import './styles/tokens.css';
import './styles/layout.css';
import { AppController } from './ui/appController';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Missing #app mount point');
new AppController(app);
