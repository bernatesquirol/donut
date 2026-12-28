import { render } from "preact";
import "../screens.css";
import "./start.css";
import { StartApp } from "./StartApp";

export function mount(root: HTMLElement): void {
  render(<StartApp />, root);
}
