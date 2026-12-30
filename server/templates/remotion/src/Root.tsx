import React from "react";
import { Composition } from "remotion";
import { Replica } from "./Replica";
import { timeline } from "./timeline";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="Replica"
      component={Replica}
      durationInFrames={timeline.durationInFrames}
      fps={timeline.fps}
      width={timeline.width}
      height={timeline.height}
    />
  );
};
