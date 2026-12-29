import { describe, it, expect, beforeEach } from 'vitest';
import {
  captureReadState,
  loadReadState,
  restoreReadState,
  saveReadState,
  readStateKey,
} from './read-state';

describe('conversation read-state helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves and loads read state from localStorage', () => {
    saveReadState('conv-1', {
      atBottom: false,
      anchorKind: 'response',
      anchorId: 'resp-42',
      offsetPx: -18,
      updatedAt: 1000,
    });
    expect(loadReadState('conv-1')).toEqual({
      atBottom: false,
      anchorKind: 'response',
      anchorId: 'resp-42',
      offsetPx: -18,
      updatedAt: 1000,
    });
  });

  it('returns null for missing or malformed entries', () => {
    expect(loadReadState('missing')).toBeNull();
    localStorage.setItem(readStateKey('bad'), '{not json');
    expect(loadReadState('bad')).toBeNull();
    localStorage.setItem(readStateKey('wrong-shape'), JSON.stringify({ atBottom: 'yes' }));
    expect(loadReadState('wrong-shape')).toBeNull();
  });

  it('captures atBottom when near the end of the scroll container', () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(container, 'scrollTop', { value: 570, writable: true, configurable: true });
    expect(captureReadState(container).atBottom).toBe(true);
  });

  it('captures the first visible message anchor and restores it with offset', () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { value: 1200, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(container, 'scrollTop', { value: 250, writable: true, configurable: true });
    container.getBoundingClientRect = () => ({ top: 100, bottom: 500, left: 0, right: 600, width: 600, height: 400, x: 0, y: 100, toJSON: () => ({}) });

    const reqEl = document.createElement('div');
    reqEl.setAttribute('data-request-id', 'req-1');
    reqEl.getBoundingClientRect = () => ({ top: 80, bottom: 200, left: 0, right: 600, width: 600, height: 120, x: 0, y: 80, toJSON: () => ({}) });
    container.appendChild(reqEl);

    const captured = captureReadState(container);
    expect(captured.atBottom).toBe(false);
    expect(captured.anchorKind).toBe('request');
    expect(captured.anchorId).toBe('req-1');
    expect(captured.offsetPx).toBe(-20);

    // Simulate reopening at scrollTop 0 where req-1 sits at top 380 (relative 280)
    container.scrollTop = 0;
    reqEl.getBoundingClientRect = () => ({ top: 380, bottom: 500, left: 0, right: 600, width: 600, height: 120, x: 0, y: 380, toJSON: () => ({}) });
    expect(restoreReadState(container, captured)).toBe(true);
    expect(container.scrollTop).toBe(300);
  });

  it('falls back to scrolling to bottom when the saved anchor no longer exists', () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(container, 'scrollTop', { value: 50, writable: true, configurable: true });
    expect(restoreReadState(container, { atBottom: false, anchorKind: 'response', anchorId: 'deleted-id', offsetPx: 0, updatedAt: 1 })).toBe(false);
    expect(container.scrollTop).toBe(900);
  });
});
