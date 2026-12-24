/** The learner's day number (langcore's day granularity: days since 1970-01-01 in the device's time zone) of a moment. Pure:
 *  the moment comes in (the composition root passes now when none is given). */
export const dayNumber = (d: Date): number => Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
