import data from '../data/service-usage.json';
import index from '../public/index.html';
import styles from '../public/styles.css';
import app from '../public/app.js';
import { createHandler } from '../handler.js';

export default {
  fetch: createHandler(data, { 'index.html': index, 'styles.css': styles, 'app.js': app }),
};
