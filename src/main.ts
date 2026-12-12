import '@fontsource/atkinson-hyperlegible-mono/latin-500.css';
import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

const target = document.getElementById('app');
if (!target) {
  throw new Error('Missing #app element');
}

mount(App, { target });
