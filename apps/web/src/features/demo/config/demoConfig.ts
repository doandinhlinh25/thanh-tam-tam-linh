/** The demo runs on fixed sample data; production images switch it off. */
export const demoEnabled = () => import.meta.env.VITE_DEMO_ENABLED !== "false";
