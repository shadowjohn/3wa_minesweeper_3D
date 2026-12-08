/* Low-detail map representations of the Blender street actors, in metres along
   市政北五路. The dedicated street view supplies the detailed meshes. */
class MapTraffic {
  constructor(world, isVisible) {
    this.world = world;
    this.visible = isVisible;
    this.seconds = 0;
    this.reduced = false;
    this.timer = null;
    this.refresh = this.refresh.bind(this);
    world.ready.then(ready => {
      if (!ready || !world.alive) return;
      const map = this.map = world.map;
      map.addSource('mine-traffic', {type:'geojson', data:this.features(), maxzoom:20});
      map.addLayer({id:'mine-traffic', type:'fill-extrusion', source:'mine-traffic', minzoom:16,
        paint:{'fill-extrusion-color':['get','color'], 'fill-extrusion-height':['get','height'],
               'fill-extrusion-base':['get','base'], 'fill-extrusion-opacity':1}});
      map.on('moveend', this.refresh);
      document.addEventListener('visibilitychange', this.refresh);
      this.refresh();
    }).catch(error => console.warn('Street map detail:', error.message));
  }

  coordinate(x, y) {
    const east = 0.859 * x + 0.511 * y;
    const north = -0.511 * x + 0.859 * y;
    return [120.6423417 + east / 101565, 24.162262 + north / 111319.5];
  }

  features() {
    const parts = [];
    const box = (x,y,length,width,base,height,color) => {
      const ring = [[-1,-1],[1,-1],[1,1],[-1,1],[-1,-1]].map(([a,b]) =>
        this.coordinate(x+a*length/2, y+b*width/2));
      parts.push({type:'Feature',properties:{color,height,base},geometry:{type:'Polygon',coordinates:[ring]}});
    };
    const wrap = (v, span) => ((v % span) + span) % span;
    const bus = 70-wrap(65+this.seconds*5.6,151);
    const car = -81+wrap(37+this.seconds*6.4,151);
    box(bus,2.7,10.8,2.5,.2,1.4,'#278b86');
    box(bus,2.7,10.5,2.4,1.4,3.1,'#e6e3cc');
    box(car,-3.1,4.4,1.8,.2,.95,'#d5b16a');
    box(car-.15,-3.1,2.15,1.56,.95,1.47,'#465965');
    ['#e2a44a','#5c97ad','#ab6660'].forEach((color,i) => {
      const phase=wrap(this.seconds*(.93+i*.1)+[30,45,55][i],250);
      const x=-57+(phase<125?phase:250-phase), y=-9-i*.52;
      box(x,y,.42,.53,0,1.45,color);
      box(x,y,.30,.29,1.45,1.75,'#bd9378');
    });
    return {type:'FeatureCollection',features:parts};
  }

  refresh() {
    clearInterval(this.timer);
    this.timer = null;
    if (!this.map || document.hidden || !this.visible() || this.map.getZoom()<16 ||
        !this.map.getBounds().contains(this.world.streetAnchor())) return;
    let last = performance.now();
    const update = () => {
      const now = performance.now();
      this.seconds += Math.min(.3,(now-last)/1000);
      last = now;
      this.map.getSource('mine-traffic')?.setData(this.features());
    };
    update();
    if (!this.reduced) this.timer = setInterval(update, 110);
  }
}
