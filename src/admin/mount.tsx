import { render } from "preact";
import "../screens.css";
import "./admin.css";
import { AdminApp } from "./AdminApp";

export function mount(root: HTMLElement): void {
  render(<AdminApp />, root);
}
