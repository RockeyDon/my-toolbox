import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ThemeRoot } from './theme/ThemeRoot';
import './styles/theme.css';
import './styles/base.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><ThemeRoot><App /></ThemeRoot></React.StrictMode>);
