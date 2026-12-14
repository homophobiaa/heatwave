"""Run with the same Python environment as build_vehicles.py."""
import unittest
from types import SimpleNamespace
import numpy as np
from local_vehicle import components, role_for


class LocalVehicleTests(unittest.TestCase):
    def test_role_precedence(self):
        for name, role in [
            ('Frame/steeringwheel/rim|Leather', 'swheel'),
            ('Frame/Batch/brakelight_l|reflector', 'tail'),
            ('Frame/Batch/headlight_l|reflector', 'head'),
            ('chassis/wheel_lf/geom00|Alloy', 'rim'),
            ('chassis/wheel_lf/geom01|Tire', 'tyre'),
            ('body/Window|glass', 'glass'),
            ('chassis/geom00|vehicle paint', 'paint'),
            ('chassis/geom03|interior', 'interior'),
        ]:
            with self.subTest(name=name):
                self.assertEqual(role_for(name), role)

    def test_components(self):
        def piece(name, x=1):
            return SimpleNamespace(name=name, role='trim', part='', P=np.array([[x, .8, 0.]]))

        recipe = {'customization': {'frontLip': 'kit_1'}}
        chunks = [piece('door_dside_f/glass'), piece('door_pside_r/handle', -1),
                  piece('engineblock'), piece('bonnet'), piece('boot'), piece('kit_1'), piece('mod_spoiler')]
        report = components(chunks, recipe)
        self.assertEqual(set(recipe['panels']), {'doorR', 'doorL2', 'hood', 'trunk'})
        self.assertIn('bay', recipe['bays'])
        self.assertEqual(report[-2]['customization'], 'frontLip')
        self.assertEqual(report[-1]['customization'], 'mod_spoiler')
        explicit = {'panels': {'doorR': {'names': 'custom'}}}
        door = piece('door_dside_f')
        components([door], explicit)
        self.assertEqual(door.name, 'door_dside_f')
        self.assertEqual(explicit['panels']['doorR']['names'], 'custom')


if __name__ == '__main__':
    unittest.main()
