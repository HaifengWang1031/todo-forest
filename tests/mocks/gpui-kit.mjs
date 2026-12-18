import { createElement } from "./element.mjs";

export const div = () => createElement("div");
export const h_flex = () => createElement("h_flex");
export const v_flex = () => createElement("v_flex");
export const image = (path) => createElement("image", { path });
export const svg = (path) => createElement("svg", { path });

export class View {
  constructor(props) { this.props = props; }
}
