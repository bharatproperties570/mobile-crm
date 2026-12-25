import { APP_MAX_WIDTH, getAppWidthFromWindow, SWEET_SPOT_PADDING } from '../responsive';

describe('responsive width layout helpers', () => {
  it('uses sweet-spot horizontal padding and caps wide viewports cleanly at APP_MAX_WIDTH', () => {
    expect(SWEET_SPOT_PADDING).toBe(10);
    expect(APP_MAX_WIDTH).toBe(580);
    expect(getAppWidthFromWindow(390)).toBe(390);
    expect(getAppWidthFromWindow(540)).toBe(540);
    expect(getAppWidthFromWindow(768)).toBe(580);
    expect(getAppWidthFromWindow(1440)).toBe(580);
  });
});
