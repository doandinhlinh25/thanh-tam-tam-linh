/**
 * The demo runs on fixed sample data. Development servers show it unless
 * VITE_DEMO_ENABLED is "false"; production builds leave it out unless the
 * variable is "true".
 */
export const demoEnabled = () => {
  const flag = import.meta.env.VITE_DEMO_ENABLED;
  return import.meta.env.DEV ? flag !== "false" : flag === "true";
};
