// Review v2, Round E (15 Dec 2026): true on the client's phone layout (23j), where PhoneFrame shows the kit's screen
// on its own (no bezel, status bar or tab bar).
import { createContext } from "react";

export const BarePhone = createContext(false);
