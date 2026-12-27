import express from 'express';
import {attachApiRoutes} from '../server/apiApp.js';

const app = express();
attachApiRoutes(app);

export default app;
