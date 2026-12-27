import type { ComponentType } from 'react';
import { news } from './news';
import { oceanHeat } from './ocean-heat';
import { photos } from './photos';
import { satellite } from './satellite';
import { ships } from './ships';
import { weather } from './weather';

/**
 * A widget is a card for the Home page plus a full page behind its tab.
 * To add one: make its file in this folder, add it to the list below, and add
 * its id under "widgets" in config.yml.
 */
export type Widget = {
  id: string;
  name: string;
  Card: ComponentType<{ open: () => void }>;
  Page: ComponentType;
  /** Wide cards sit in the top row of the Home page. */
  wide?: 'big' | 'side';
};

export const WIDGETS: Widget[] = [satellite, weather, photos, oceanHeat, ships, news];
