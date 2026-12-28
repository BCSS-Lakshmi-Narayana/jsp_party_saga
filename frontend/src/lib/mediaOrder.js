/**
 * Order in which the links of a photo or video are tried. Facebook's file hosts
 * often time out when opened directly, so those go through our server first;
 * everything else is tried directly first.
 */
export const orderMediaLinks = (raw, proxied) => [
    ...new Set([...raw.filter((u) => !/\.fbcdn\.net\//i.test(u)), ...proxied, ...raw].filter(Boolean))
];
