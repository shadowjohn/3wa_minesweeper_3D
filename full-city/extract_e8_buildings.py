"""Read only the model IDs, heights and footprints needed by the Taichung board.

Run on the machine containing the E8 source SQLite database. Redirect stdout to
an intermediate JSON outside the game repository.
"""
import argparse
import json
import sqlite3
import sys
from pathlib import Path


def extract(filename):
    uri = Path(filename).resolve().as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as db:
        # The R-tree companion supplied by this E8 export indexes representative
        # points, so scan a 150 m margin before intersecting the actual polygons.
        rows = db.execute("""
            SELECT b.build_id, b.build_h, b.build_no, b.h_source, b.source, b.mdate,
                   b.buildtype, b.GEOMETRY_WKT
            FROM [8_INDEX] i JOIN [8] b ON b.ogc_fid=i.pkid
            WHERE i.x BETWEEN 120.6340 AND 120.6512
              AND i.y BETWEEN 24.1543 AND 24.1703
            ORDER BY b.build_id
        """)
        json.dump(list(rows), sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database")
    extract(parser.parse_args().database)
